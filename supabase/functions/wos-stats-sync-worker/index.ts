// Deployed Supabase Edge Function wos-stats-sync-worker, version 7.
// Keep credentials in Supabase runtime secrets, never in this file.
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}
function retryDelay(response: Response, attempts: number): number {
  const raw = response.headers.get("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 86400);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(5, Math.min(86400, Math.ceil((date - Date.now()) / 1000)));
  }
  return Math.min(900, 60 * (2 ** Math.min(Math.max(attempts - 1, 0), 4)));
}
function resourceUrl(type: string, key: string, stateId: number): string | null {
  const base = "https://api.whiteoutstats.com/v1";
  if (type === "player" && key === "144877615") {
    return `${base}/players/${encodeURIComponent(key)}?id_type=uid&include=base,heroes,ranks,chief_gear,troops&max_age=3600&wait=25`;
  }
  if (type === "player_heroes" && key.startsWith("chief:")) {
    const chiefId = key.slice(6);
    if (!/^\d{5,12}$/.test(chiefId)) return null;
    return `${base}/players/${encodeURIComponent(chiefId)}?id_type=chief_id&include=base,heroes&max_age=3600&wait=25`;
  }
  if (type === "alliance" && ["ARX", "CAT", "IDN", "VNX", "ZXC"].includes(key)) {
    return `${base}/alliances/${stateId}/${encodeURIComponent(key)}?include=info,roster&max_age=3600&wait=25`;
  }
  if (type === "state" && key === String(stateId)) {
    return `${base}/states/${stateId}?include=boards&limit=100`;
  }
  if (type === "personal_power_ranks" && key === "personal_power") {
    return `${base}/states/${stateId}/ranks?board=personal_power&limit=100`;
  }
  if (type === "alliance_power_ranks" && key === "alliance_power") {
    return `${base}/states/${stateId}/ranks?board=alliance_power&limit=100`;
  }
  return null;
}


const ALLIANCE_TAGS = ["ARX", "CAT", "IDN", "VNX", "ZXC"] as const;
type AllianceSyncInput = { resource: { key: string }; payload: unknown };

async function protectAllianceRosters(
  admin: ReturnType<typeof createClient>,
  stateId: number,
  incoming: AllianceSyncInput[],
): Promise<{ payloads: Map<string, unknown>; skipped: number; preserved: number }> {
  const { data: saved, error: savedError } = await admin.from("wos_stats_api_snapshots")
    .select("resource_key,payload,synced_at")
    .eq("state_id", stateId).eq("resource_type", "alliance")
    .in("resource_key", [...ALLIANCE_TAGS]);
  if (savedError) throw new Error("Could not inspect saved alliance rosters: " + savedError.message);

  const savedByTag = new Map<string, Record<string, unknown>>();
  for (const row of saved || []) savedByTag.set(String(row.resource_key), row.payload as Record<string, unknown>);

  const candidateById = new Map<string, { state_id: number; chief_id: string; alliance_tag: string; nickname: string | null }>();
  const addCandidates = (tag: string, members: unknown) => {
    if (!Array.isArray(members)) return;
    for (const raw of members) {
      if (!raw || typeof raw !== "object") continue;
      const member = raw as Record<string, unknown>;
      const id = String(member.chief_id ?? member.fid ?? "").trim();
      if (!/^\d{5,12}$/.test(id) || candidateById.has(id)) continue;
      candidateById.set(id, {
        state_id: stateId, chief_id: id, alliance_tag: tag,
        nickname: typeof member.nick_name === "string" ? member.nick_name : null,
      });
    }
  };

  // TAL's existing roster is the canonical first-registration source.
  // Oldest created_at wins when legacy data already contains the same Game ID twice.
  const { data: talRoster, error: talRosterError } = await admin.from("troops_power")
    .select("game_id,alliance,nickname,created_at,id")
    .not("game_id", "is", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (talRosterError) throw new Error("Could not inspect existing TAL player registrations: " + talRosterError.message);
  for (const row of talRoster || []) {
    const id = String(row.game_id ?? "").trim();
    const tag = String(row.alliance ?? "");
    if (!/^\d{5,12}$/.test(id) || !ALLIANCE_TAGS.includes(tag as typeof ALLIANCE_TAGS[number]) || candidateById.has(id)) continue;
    candidateById.set(id, {
      state_id: stateId, chief_id: id, alliance_tag: tag,
      nickname: typeof row.nickname === "string" ? row.nickname : null,
    });
  }

  // Existing snapshots establish ownership after TAL's canonical first-registration records.
  for (const tag of ALLIANCE_TAGS) addCandidates(tag, savedByTag.get(tag)?.members);
  const incomingByTag = new Map<string, Record<string, unknown>>();
  for (const item of incoming) {
    const tag = String(item.resource.key);
    if (!ALLIANCE_TAGS.includes(tag as typeof ALLIANCE_TAGS[number])) continue;
    const payload = item.payload && typeof item.payload === "object"
      ? item.payload as Record<string, unknown> : {};
    incomingByTag.set(tag, payload);
  }
  for (const tag of ALLIANCE_TAGS) addCandidates(tag, incomingByTag.get(tag)?.members);

  const ids = [...candidateById.keys()];
  if (!ids.length) return { payloads: new Map(), skipped: 0, preserved: 0 };
  const candidates = [...candidateById.values()];
  const { error: registryError } = await admin.from("wos_stats_player_alliance_registry")
    .upsert(candidates, { onConflict: "state_id,chief_id", ignoreDuplicates: true });
  if (registryError) throw new Error("Could not register canonical player alliances: " + registryError.message);

  const { data: registry, error: registryReadError } = await admin.from("wos_stats_player_alliance_registry")
    .select("chief_id,alliance_tag").eq("state_id", stateId).in("chief_id", ids);
  if (registryReadError) throw new Error("Could not verify canonical player alliances: " + registryReadError.message);
  const ownerById = new Map((registry || []).map((row: Record<string, unknown>) =>
    [String(row.chief_id), String(row.alliance_tag)]));

  const payloads = new Map<string, unknown>();
  let skipped = 0, preserved = 0;
  for (const tag of ALLIANCE_TAGS) {
    const payload = incomingByTag.get(tag);
    if (!payload) continue;
    const nextMembers = Array.isArray(payload.members) ? payload.members as unknown[] : [];
    const kept: unknown[] = [];
    const present = new Set<string>();
    for (const raw of nextMembers) {
      if (!raw || typeof raw !== "object") { kept.push(raw); continue; }
      const member = raw as Record<string, unknown>;
      const id = String(member.chief_id ?? member.fid ?? "").trim();
      if (!/^\d{5,12}$/.test(id)) { kept.push(raw); continue; }
      present.add(id);
      if (ownerById.get(id) === tag) kept.push(raw);
      else skipped++;
    }

    // Never lose the previously registered player's record just because a transient
    // provider roster omits them while showing them in another alliance.
    const oldMembers = Array.isArray(savedByTag.get(tag)?.members)
      ? savedByTag.get(tag)!.members as unknown[] : [];
    for (const raw of oldMembers) {
      if (!raw || typeof raw !== "object") continue;
      const member = raw as Record<string, unknown>;
      const id = String(member.chief_id ?? member.fid ?? "").trim();
      if (/^\d{5,12}$/.test(id) && ownerById.get(id) === tag && !present.has(id)) {
        kept.push(raw);
        present.add(id);
        preserved++;
      }
    }
    payloads.set(tag, { ...payload, members: kept, member_count: kept.length });
  }
  return { payloads, skipped, preserved };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_" + "SERVICE_ROLE_KEY");
  const apiKey = Deno.env.get("WOS_STATS_API_KEY");
  if (!supabaseUrl || !serviceKey || !apiKey) return reply(500, { error: "Worker server configuration is incomplete" });

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: config, error: configError } = await admin.from("wos_stats_sync_queue_config").select("worker_secret").eq("id", true).maybeSingle();
  if (configError || !config?.worker_secret) return reply(500, { error: "Queue worker configuration unavailable" });
  const supplied = req.headers.get("x-wos-queue-secret") || "";
  if (!supplied || supplied !== config.worker_secret) return reply(401, { error: "Invalid queue worker authorization" });


  const { data: queuedJobs, error: readError } = await admin.from("wos_stats_sync_queue")
    .select("*").eq("status", "queued").lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at", { ascending: true }).limit(10);
  if (readError) return reply(500, { error: "Could not read sync queue", detail: readError.message });
  if (!queuedJobs?.length) return reply(200, { ok: true, processed: false, message: "Queue is empty or waiting for retry time.", batchSize: 0 });

  // Claim up to five jobs atomically (status guard prevents duplicate workers).
  const claimed = (await Promise.all(queuedJobs.map(async (candidate) => {
    const attempts = Number(candidate.attempts || 0) + 1;
    const { data: job, error: claimError } = await admin.from("wos_stats_sync_queue")
      .update({ status: "processing", attempts, updated_at: new Date().toISOString() })
      .eq("id", candidate.id).eq("status", "queued").select("*").maybeSingle();
    if (claimError) throw new Error("Could not claim queued resource " + candidate.id + ": " + claimError.message);
    return job;
  }))).filter(Boolean);

  if (!claimed.length) return reply(200, { ok: true, processed: false, message: "Another worker claimed the available queue items.", batchSize: 0 });

  async function processJob(job: Record<string, any>) {
    const attempts = Number(job.attempts || 1);
    const url = resourceUrl(job.resource_type, job.resource_key, Number(job.state_id));
    if (!url) {
      await admin.from("wos_stats_sync_queue").update({ status: "failed", last_error: "Unsupported queued resource", updated_at: new Date().toISOString() }).eq("id", job.id);
      return { key: job.resource_key, resource: job.resource_type, failed: true, reason: "unsupported_resource" };
    }

    try {
      const response = await fetch(url, {
        headers: { "Authorization": `Bearer ${apiKey}`, "Accept": "application/json" },
        signal: AbortSignal.timeout(65000),
      });
      const raw = await response.text();
      let payload: unknown;
      try { payload = JSON.parse(raw); } catch { payload = { providerText: raw.slice(0, 1000) }; }

      if (response.ok || response.status === 202) {
        let safePayload = payload;
        let duplicatePlayersSkipped = 0;
        let previouslyRegisteredPlayersPreserved = 0;
        if (job.resource_type === "alliance") {
          const protection = await protectAllianceRosters(admin, Number(job.state_id), [
            { resource: { key: String(job.resource_key) }, payload },
          ]);
          safePayload = protection.payloads.get(String(job.resource_key)) ?? payload;
          duplicatePlayersSkipped = protection.skipped;
          previouslyRegisteredPlayersPreserved = protection.preserved;
        }
        const p = safePayload && typeof safePayload === "object" ? safePayload as Record<string, unknown> : {};
        const { error: saveError } = await admin.from("wos_stats_api_snapshots").upsert({
          state_id: job.state_id,
          resource_type: job.resource_type,
          resource_key: job.resource_key,
          payload: safePayload,
          provider_fresh: typeof p.fresh === "boolean" ? p.fresh : null,
          provider_refresh: typeof p.refresh === "string" ? p.refresh : null,
          provider_cached_at: typeof p.cached_at === "string" ? p.cached_at : null,
          synced_at: new Date().toISOString(),
        }, { onConflict: "state_id,resource_type,resource_key" });
        if (saveError) throw new Error("Snapshot save failed: " + saveError.message);
        await admin.from("wos_stats_sync_queue").update({
          status: "done", last_status: response.status, last_error: null, updated_at: new Date().toISOString(),
        }).eq("id", job.id);
        return { key: job.resource_key, resource: job.resource_type, status: response.status, done: true, attempts, duplicatePlayersSkipped, previouslyRegisteredPlayersPreserved };
      }

      const retryable = response.status === 429 || response.status >= 500;
      const exhausted = attempts >= 12;
      if (retryable && !exhausted) {
        const delay = retryDelay(response, attempts);
        await admin.from("wos_stats_sync_queue").update({
          status: "queued",
          next_attempt_at: new Date(Date.now() + delay * 1000).toISOString(),
          last_status: response.status,
          last_error: `Provider HTTP ${response.status}: ${raw.slice(0, 400)}`,
          updated_at: new Date().toISOString(),
        }).eq("id", job.id);
        return { key: job.resource_key, resource: job.resource_type, status: response.status, requeued: true, retryInSeconds: delay, attempts };
      }

      await admin.from("wos_stats_sync_queue").update({
        status: "failed", last_status: response.status,
        last_error: `Provider HTTP ${response.status}: ${raw.slice(0, 400)}`,
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
      return { key: job.resource_key, resource: job.resource_type, status: response.status, failed: true, attempts };
    } catch (error) {
      const exhausted = attempts >= 12;
      const delay = Math.min(900, 60 * (2 ** Math.min(attempts - 1, 4)));
      await admin.from("wos_stats_sync_queue").update({
        status: exhausted ? "failed" : "queued",
        next_attempt_at: new Date(Date.now() + delay * 1000).toISOString(),
        last_error: String(error).slice(0, 500),
        updated_at: new Date().toISOString(),
      }).eq("id", job.id);
      return { key: job.resource_key, resource: job.resource_type, failed: exhausted, requeued: !exhausted, retryInSeconds: exhausted ? null : delay, detail: String(error).slice(0, 200) };
    }
  }

  const results = await Promise.all(claimed.map(processJob));
  return reply(200, {
    ok: true,
    processed: results.length,
    batchSize: 10,
    done: results.filter((r) => r.done).length,
    requeued: results.filter((r) => r.requeued).length,
    failed: results.filter((r) => r.failed).length,
    results,
  });
});
