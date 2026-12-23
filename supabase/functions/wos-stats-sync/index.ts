// Deployed Supabase Edge Function wos-stats-sync, version 10.
// Keep credentials in Supabase runtime secrets, never in this file.
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-wos-queue-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" };

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}
const OWNER_USER_ID = "eba42ef2-d510-4fd5-b64f-15a4498a925a";
function jwtClaims(token: string): { role?: string; sub?: string } | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized + "=".repeat((4 - normalized.length % 4) % 4)));
  } catch { return null; }
}

type Resource = {
  type: string;
  key: string;
  url: string;
};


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
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "POST only" });

  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "");
  const claims = bearer ? jwtClaims(bearer) : null;
  const isOwner = !!claims && claims.role === "authenticated" && claims.sub === OWNER_USER_ID;

  const apiKey = Deno.env.get("WOS_STATS_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_" + "SERVICE_ROLE_KEY");
  if (!apiKey) return reply(500, { error: "WOS_STATS_API_KEY secret is not configured" });
  if (!supabaseUrl || !serviceKey) return reply(500, { error: "Supabase server credentials unavailable" });

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  if (!isOwner) {
    const supplied = req.headers.get("x-wos-queue-secret") || "";
    const { data: config, error: configError } = await admin.from("wos_stats_sync_queue_config")
      .select("worker_secret").eq("id", true).maybeSingle();
    if (configError || !config?.worker_secret || !supplied || supplied !== config.worker_secret) {
      return reply(403, { error: "Authorized project owner session or internal sync secret required" });
    }
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = await req.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed;
  } catch { return reply(400, { error: "Invalid JSON body" }); }

  const stateId = Number(body.stateId ?? 3475);
  const playerUid = String(body.playerUid ?? "144877615");
  const allianceTags = ["ARX", "CAT", "IDN", "VNX", "ZXC"] as const;
  if (stateId !== 3475 || playerUid !== "144877615") {
    return reply(400, { error: "This sync is restricted to State 3475 and UID 144877615." });
  }

  const base = "https://api.whiteoutstats.com/v1";
  const resources: Resource[] = [
    { type: "player", key: playerUid, url: `${base}/players/${encodeURIComponent(playerUid)}?id_type=uid&include=base,heroes,ranks,chief_gear,troops&max_age=3600&wait=25` },
    ...allianceTags.map((tag) => ({
      type: "alliance",
      key: tag,
      url: `${base}/alliances/${stateId}/${encodeURIComponent(tag)}?include=info,roster&max_age=3600&wait=25`,
    })),
    { type: "state", key: String(stateId), url: `${base}/states/${stateId}?include=boards&limit=100` },
    { type: "personal_power_ranks", key: "personal_power", url: `${base}/states/${stateId}/ranks?board=personal_power&limit=100` },
    { type: "alliance_power_ranks", key: "alliance_power", url: `${base}/states/${stateId}/ranks?board=alliance_power&limit=100` },
  ];

  const fetchResource = async (resource: Resource) => {
    const response = await fetch(resource.url, {
      headers: { "Authorization": `Bearer ${apiKey}`, "Accept": "application/json" },
      signal: AbortSignal.timeout(70000),
    });
    const raw = await response.text();
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { payload = { providerText: raw.slice(0, 1000) }; }
    if (!response.ok && response.status !== 202) {
      return { resource, ok: false, status: response.status, retryAfter: response.headers.get("retry-after"), payload };
    }
    return { resource, ok: true, status: response.status, retryAfter: null, payload };
  };

  let results: Awaited<ReturnType<typeof fetchResource>>[];
  try { results = await Promise.all(resources.map(fetchResource)); }
  catch (error) {
    return reply(502, { error: "Could not reach Whiteout Stats API", detail: String(error).slice(0, 240) });
  }

  const successes = results.filter((item) => item.ok);
  const failures = results.filter((item) => !item.ok);


  // Persist rate-limited resources so the scheduled worker can retry them
  // after the provider's cooldown instead of losing a partial sync.
  const limited = failures.filter((item) => item.status === 429);
  let queued = 0;
  if (limited.length) {
    const queueRows = limited.map((item) => {
      const retrySeconds = Number(item.retryAfter);
      return {
        state_id: stateId,
        resource_type: item.resource.type,
        resource_key: item.resource.key,
        status: "queued",
        attempts: 0,
        next_attempt_at: Number.isFinite(retrySeconds) && retrySeconds > 0
          ? new Date(Date.now() + Math.min(retrySeconds, 86400) * 1000).toISOString()
          : new Date(Date.now() + 60_000).toISOString(),
        last_status: 429,
        last_error: "Whiteout Stats API rate limit (429)",
        updated_at: new Date().toISOString(),
      };
    });
    const { error: queueError } = await admin.from("wos_stats_sync_queue").upsert(queueRows, {
      onConflict: "state_id,resource_type,resource_key",
    });
    if (queueError) return reply(500, { error: "Rate-limited resources could not be queued", detail: queueError.message });
    queued = queueRows.length;
  }
  if (!successes.length && failures.length === limited.length) {
    return reply(202, {
      ok: true,
      stateId,
      synced: 0,
      queued,
      pending: true,
      message: "Whiteout Stats API is rate-limiting requests. Resources were queued for automatic retry.",
    });
  }
  const allianceProtection = await protectAllianceRosters(
    admin, stateId, successes.filter((item) => item.resource.type === "alliance"),
  );
  const rows = successes.map((item) => {
    const p = item.payload && typeof item.payload === "object" ? item.payload as Record<string, unknown> : {};
    return {
      state_id: stateId,
      resource_type: item.resource.type,
      resource_key: item.resource.key,
      payload: item.resource.type === "alliance" ? (allianceProtection.payloads.get(item.resource.key) ?? item.payload) : item.payload,
      provider_fresh: typeof p.fresh === "boolean" ? p.fresh : null,
      provider_refresh: typeof p.refresh === "string" ? p.refresh : null,
      provider_cached_at: typeof p.cached_at === "string" ? p.cached_at : null,
      synced_at: new Date().toISOString(),
    };
  });

  const { error: saveError } = await admin.from("wos_stats_api_snapshots").upsert(rows, {
    onConflict: "state_id,resource_type,resource_key",
  });
  if (saveError) return reply(500, { error: "Whiteout Stats data fetched but database save failed", detail: saveError.message });

  // Queue one Heroes profile lookup per canonical TAL Game ID. The provider
  // charges per player, so the worker processes these gradually under its rate limit.
  const heroChiefIds = new Set<string>();
  for (const [tag, payload] of allianceProtection.payloads.entries()) {
    const members = payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).members)
      ? (payload as Record<string, unknown>).members as Record<string, unknown>[] : [];
    for (const member of members) {
      const chiefId = String(member.chief_id ?? member.fid ?? "").trim();
      if (/^\d{5,12}$/.test(chiefId)) heroChiefIds.add(chiefId);
    }
  }
  let heroesQueued = 0;
  if (heroChiefIds.size) {
    const ids = [...heroChiefIds];
    const { data: existingHeroes, error: heroReadError } = await admin.from("wos_stats_api_snapshots")
      .select("resource_key,synced_at")
      .eq("state_id", stateId).eq("resource_type", "player_heroes").in("resource_key", ids.map(id => "chief:" + id));
    if (heroReadError) return reply(500, { error: "Could not inspect saved Heroes profiles", detail: heroReadError.message });
    const freshBefore = Date.now() - 2 * 60 * 60 * 1000;
    const savedAt = new Map((existingHeroes || []).map((row: Record<string, unknown>) =>
      [String(row.resource_key), Date.parse(String(row.synced_at || ""))]));
    const pendingIds = ids.filter(id => {
      const timestamp = savedAt.get("chief:" + id);
      return !Number.isFinite(timestamp) || Number(timestamp) < freshBefore;
    });
    if (pendingIds.length) {
      const keys = pendingIds.map(id => "chief:" + id);
      const { data: existingJobs, error: jobsReadError } = await admin.from("wos_stats_sync_queue")
        .select("resource_key,status")
        .eq("state_id", stateId).eq("resource_type", "player_heroes")
        .in("resource_key", keys);
      if (jobsReadError) return reply(500, { error: "Could not inspect existing Heroes jobs", detail: jobsReadError.message });
      const statusByKey = new Map((existingJobs || []).map((job: Record<string, unknown>) =>
        [String(job.resource_key), String(job.status)]));
      // Requeue completed/failed jobs when their snapshots become stale, but do not
      // interrupt jobs already queued or being processed by the minute worker.
      const enqueueIds = pendingIds.filter(id => {
        const status = statusByKey.get("chief:" + id);
        return !status || status === "done" || status === "failed";
      });
      if (enqueueIds.length) {
        const jobs = enqueueIds.map(id => ({
          state_id: stateId, resource_type: "player_heroes", resource_key: "chief:" + id,
          status: "queued", attempts: 0, next_attempt_at: new Date().toISOString(),
          last_status: null, last_error: null, updated_at: new Date().toISOString(),
        }));
        const { error: queueError } = await admin.from("wos_stats_sync_queue").upsert(jobs, {
          onConflict: "state_id,resource_type,resource_key",
        });
        if (queueError) return reply(500, { error: "Heroes profiles could not be queued", detail: queueError.message });
      }
      heroesQueued = enqueueIds.length;
    }
  }

  return reply(200, {
    ok: true,
    stateId,
    synced: rows.length,
    heroesDetected: heroChiefIds.size,
    heroesQueued,
    duplicatePlayersSkipped: allianceProtection.skipped,
    previouslyRegisteredPlayersPreserved: allianceProtection.preserved,
    partial: failures.length > 0,
    queued,
    pending: queued > 0,
    providerErrors: failures.map((item) => ({ resource: item.resource.type, key: item.resource.key, status: item.status })),
    resources: rows.map((row) => ({
      type: row.resource_type,
      key: row.resource_key,
      fresh: row.provider_fresh,
      refresh: row.provider_refresh,
    })),
    note: "API key remains server-side. Raw API responses are stored in the restricted snapshot table.",
  });
});