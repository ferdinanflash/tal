// ================= Player Power source: PLAYER POWER (NOT TROOPS POWER) =================
let wosPowerSnapshot = null;
const wosAllianceAnimatedValues = new Map();
let allianceRosterSortBy = 'troops_power';
let wosPowerFetchedAt = 0;
let wosPowerLoadPromise = null;
let wosPowerCacheAuthKey = null;
let wosPowerLoadAuthKey = null;

function wosPowerEscape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
        '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    })[ch]);
}
function wosPowerNumber(value) {
    // Power is an integer. Normalize API strings that may arrive with either
    // comma or dot thousands separators before converting them.
    const normalized = typeof value === 'string'
        ? value.trim().replace(/[.,\s]/g, '')
        : value;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
}
function wosPowerFormat(value) {
    // Indonesian grouping uses dots: 1.234.567 (not 1,234,567).
    return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(wosPowerNumber(value));
}
function wosPlayerPowerValue(player) {
    if (!player) return 0;
    return wosPowerNumber(player.power ?? player.score ?? player.total_power ?? player.totalPower);
}
async function loadWosPowerSnapshot(force = false) {
    // Auth state is supplied by core.js. Do not call getSession() again here:
    // overlapping Auth lock reads can stall the Power request on mobile browsers.
    let readToken = (typeof currentAuthAccessToken !== 'undefined' && currentAuthAccessToken)
        ? currentAuthAccessToken
        : SUPABASE_ANON_KEY;
    let authKey = (typeof isAdmin !== 'undefined' && isAdmin) ? 'authenticated-session' : 'anonymous';

    if (wosPowerCacheAuthKey !== authKey) {
        wosPowerSnapshot = null;
        wosPowerFetchedAt = 0;
        wosPowerCacheAuthKey = authKey;
    }
    if (!force && wosPowerSnapshot && Date.now() - wosPowerFetchedAt < 5 * 60 * 1000) return wosPowerSnapshot;
    if (wosPowerLoadPromise && wosPowerLoadAuthKey === authKey) return wosPowerLoadPromise;

    wosPowerLoadAuthKey = authKey;
    wosPowerLoadPromise = (async () => {
        try {
            const response = await fetch(SUPABASE_URL + '/functions/v1/wos-stats-read', {
                method: 'GET',
                headers: {
                    'apikey': SUPABASE_ANON_KEY,
                    'Authorization': 'Bearer ' + readToken
                },
                cache: 'no-store'
            });
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.error || 'Player Power source snapshot unavailable');

            // Do not let a slower request for the previous identity overwrite
            // a newer session's snapshot.
            if (wosPowerCacheAuthKey !== authKey) return wosPowerSnapshot;
            wosPowerSnapshot = result;
            wosPowerFetchedAt = Date.now();
            renderWosAllianceMenuTotals();
            if (typeof renderWosPowerBoard === 'function') renderWosPowerBoard();
            if (typeof renderTable === 'function') renderTable();
            return result;
        } catch (error) {
            console.warn('[TAL] Player Power source Power snapshot:', error);
            return wosPowerCacheAuthKey === authKey ? wosPowerSnapshot : null;
        } finally {
            if (wosPowerLoadAuthKey === authKey) {
                wosPowerLoadPromise = null;
                wosPowerLoadAuthKey = null;
            }
        }
    })();
    return wosPowerLoadPromise;
}

function animateWosAlliancePower(target, finalValue) {
    const end = Math.max(0, Number(finalValue) || 0);
    const key = target.closest('[data-wos-alliance-power]')?.getAttribute('data-wos-alliance-power') || target;
    const start = Math.min(Number(wosAllianceAnimatedValues.get(key) ?? target.dataset.animatedPower ?? 0), end);
    wosAllianceAnimatedValues.set(key, end);
    target.dataset.animatedPower = String(end);
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        target.textContent = wosPowerFormat(end);
        return;
    }
    const startedAt = performance.now();
    const duration = 1150;
    const tick = now => {
        const progress = Math.min(1, (now - startedAt) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        target.textContent = wosPowerFormat(Math.round(start + (end - start) * eased));
        if (progress < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

function renderWosAllianceMenuTotals() {
    if (!wosPowerSnapshot) return;
    const byTag = new Map((wosPowerSnapshot.alliances || []).map(a => [String(a.tag).toUpperCase(), a]));
    (wosPowerSnapshot.alliancePower || []).forEach(a => {
        const tag = String(a.tag || '').toUpperCase();
        if (!byTag.has(tag)) byTag.set(tag, { tag, power: a.power, memberCount: a.memberCount });
    });
    ['ARX','CAT','IDN','VNX','ZXC'].forEach(tag => {
        const item = byTag.get(tag);
        document.querySelectorAll('[data-wos-alliance-power="' + tag + '"]').forEach(target => {
            target.innerHTML = '<span class="wos-alliance-menu-power">Total Power · <strong class="wos-alliance-power-value">0</strong></span><span class="wos-alliance-menu-leader"><span class="wos-leader-crown" aria-hidden="true">👑</span><span class="wos-leader-name">' + (item && item.leaderName ? wosPowerEscape(item.leaderName) : 'Pending sync') + '</span></span>';
            const valueEl = target.querySelector('.wos-alliance-power-value');
            if (valueEl) {
                if (item) animateWosAlliancePower(valueEl, item.power);
                else valueEl.textContent = 'Pending sync';
            }
        });
    });

    const gainEl = document.getElementById('state-power-gain-7d-value');
    if (gainEl) {
        const gain = Number(wosPowerSnapshot.statePowerGain7d);
        gainEl.textContent = Number.isFinite(gain) && gain > 0 ? '+' + wosPowerFormat(gain) : 'Pending sync';
    }
}
function wosExpeditionDetailsHtml(troops, checkedAt) {
    const rows = Array.isArray(troops) ? troops : [];
    const checkedNumber = Number(checkedAt);
    const checkedDate = checkedAt
        ? new Date(Number.isFinite(checkedNumber) && checkedNumber > 0 && checkedNumber < 1e12 ? checkedNumber * 1000 : checkedAt)
        : null;
    const checkedLabel = checkedDate && !Number.isNaN(checkedDate.getTime())
        ? 'Last checked: ' + checkedDate.toLocaleString()
        : 'Expedition Arena defence';
    if (!rows.length) {
        const label = checkedAt ? 'No troop data' : 'Not synced';
        return '<span class="wos-expedition-missing" title="' + wosPowerEscape(checkedLabel) + '">' + label + '</span>';
    }
    const labels = { infantry: 'Infantry', lancer: 'Lancer', marksman: 'Marksman' };
    const body = rows.map(t => {
        const type = labels[String(t.type || '').toLowerCase()] || String(t.type || 'Unknown');
        const tier = Number(t.tier) > 0 ? 'T' + Number(t.tier) : '—';
        const level = Number(t.fireCrystalLevel ?? t.fire_crystal_level);
        const fc = level > 0 ? 'FC' + level : '—';
        return '<tr><td>' + wosPowerEscape(type) + '</td><td>' + wosPowerEscape(tier) + '</td><td>' + wosPowerEscape(fc) + '</td></tr>';
    }).join('');
    return '<details class="wos-expedition-details"><summary title="' + wosPowerEscape(checkedLabel) + '">View troops (' + rows.length + ')</summary>' +
        '<table class="wos-expedition-mini"><thead><tr><th>Troop</th><th>Tier</th><th>Fire Crystal</th></tr></thead><tbody>' +
        body + '</tbody></table></details>';
}
function wosExpeditionCellForGameId(gameId) {
    const map = wosPowerSnapshot && wosPowerSnapshot.expeditionByChiefId;
    const item = map && map[String(gameId || '').trim()];
    return wosExpeditionDetailsHtml(item && item.troops, item && item.checkedAt);
}
function wosHeroesForGameId(gameId) {
    const map = wosPowerSnapshot && wosPowerSnapshot.heroesByChiefId;
    const heroes = map && map[String(gameId || '').trim()];
    return Array.isArray(heroes) ? heroes : [];
}
function wosHeroesButton(gameId) {
    const count = wosHeroesForGameId(gameId).length;
    return '<button type="button" class="wos-heroes-btn" data-gameid="' +
        wosPowerEscape(String(gameId || '')) + '" onclick="openWosHeroesModal(this.dataset.gameid)" ' +
        'title="' + count + ' Heroes recorded">' +
        'Heroes' + (count ? ' · ' + count : '') + '</button>';
}
function openWosHeroesModal(gameId) {
    const modal = document.getElementById('wos-heroes-modal');
    const body = document.getElementById('wos-heroes-body');
    const title = document.getElementById('wos-heroes-title');
    const subtitle = document.getElementById('wos-heroes-subtitle');
    if (!modal || !body) return;
    const id = String(gameId || '').trim();
    const heroes = wosHeroesForGameId(id);
    const player = loadedTroopsData.find(p => String(p.game_id || '').trim() === id);
    if (title) title.textContent = 'Heroes · ' + (player?.nickname || id);
    if (subtitle) subtitle.textContent = heroes.length + ' recorded · Game ID ' + id;
    if (!heroes.length) {
        body.innerHTML = '<div class="wos-heroes-empty">No Heroes data recorded for this player yet. It will appear after the API sync worker processes this profile.</div>';
    } else {
        body.innerHTML = heroes.map(function(hero) {
            const name = wosPowerEscape(hero.name || 'Unknown Hero');
            const level = Number(hero.level) || 0;
            const stars = Number(hero.stars != null ? hero.stars : hero.star) || 0;
            const starLabel = wosPowerEscape(hero.star_label || (stars ? stars + ' Stars' : '—'));
            const iconPath = String(hero.icon || '');
            const iconUrl = iconPath.indexOf('/assets/') === 0 ? 'https://api.whiteoutstats.com' + iconPath : '';
            const gear = Array.isArray(hero.gear) ? hero.gear : [];
            const skills = Array.isArray(hero.skill_levels) ? hero.skill_levels : [];
            const exclusive = hero.exclusive_gear && typeof hero.exclusive_gear === 'object' ? hero.exclusive_gear : null;
            const gearHtml = gear.length ? '<div class="wos-hero-gear">' + gear.map(function(item) {
                return '<div><span>' + wosPowerEscape(item.slot || item.name || 'Gear') + '</span><strong>' +
                    wosPowerEscape(item.quality_label || item.quality_key || '—') + ' · +' +
                    (Number(item.enhancement_level != null ? item.enhancement_level : item.gear_level) || 0) + '</strong>' +
                    (Number(item.refine_level) > 0 ? '<small>Refine ' + Number(item.refine_level) + '</small>' : '') + '</div>';
            }).join('') + '</div>' : '<div class="wos-hero-muted">No equipped hero gear recorded</div>';
            const skillsHtml = skills.length ? '<div class="wos-hero-skills">' + skills.map(function(skill) {
                return '<span>Skill ' + wosPowerEscape(String(skill.id || '').slice(-1) || '—') +
                    ' <b>Lv.' + (Number(skill.level) || 0) + '</b></span>';
            }).join('') + '</div>' : '';
            const exclusiveHtml = exclusive ? '<div class="wos-hero-exclusive"><span>Exclusive · ' +
                wosPowerEscape(exclusive.name || 'Gear') + '</span><b>Lv.' +
                (Number(exclusive.level != null ? exclusive.level : hero.exclusive_gear_level) || 0) + '</b></div>' : '';
            return '<article class="wos-hero-card">' +
                (iconUrl ? '<img class="wos-hero-icon" src="' + wosPowerEscape(iconUrl) + '" alt="' + name + '" loading="lazy">' : '<div class="wos-hero-icon wos-hero-icon-empty">✦</div>') +
                '<div class="wos-hero-main"><div class="wos-hero-heading"><strong>' + name + '</strong><span>' + starLabel + '</span></div>' +
                '<div class="wos-hero-meta">Level ' + level + ' · ' + stars + ' Stars</div>' +
                skillsHtml + gearHtml + exclusiveHtml + '</div></article>';
        }).join('');
    }
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
}
function closeWosHeroesModal() {
    const modal = document.getElementById('wos-heroes-modal');
    if (modal) modal.classList.add('hidden');
    document.body.style.overflow = '';
}

function wosFurnaceDisplayLevel(value) {
    if (value === null || value === undefined || value === '') return '—';
    const raw = String(value).trim().toUpperCase();
    // FC1–FC10 each represent five Furnace levels after Furnace 30.
    // FC1 = level 35, FC8 = level 70, FC10 = level 80.
    const fc = raw.match(/(?:FC|FIRE\s*CRYSTAL)\s*[-:]?\s*(\d+)(?:\s*[-:]?\s*(\d+))?/i);
    if (fc) {
        const fcLevel = Math.max(1, Math.min(10, Number(fc[1])));
        const step = fc[2] ? Math.max(1, Math.min(5, Number(fc[2]))) : 5;
        return String(30 + ((fcLevel - 1) * 5) + step);
    }
    const furnace = raw.match(/(?:FURNACE|TUNGKU)\s*[-:]?\s*(\d+)/i);
    if (furnace) return String(Math.max(1, Math.min(80, Number(furnace[1]))));
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 80) return String(numeric);
    return raw;
}

function wosFurnaceCellHtml(value) {
    const level = wosFurnaceDisplayLevel(value);
    const numericLevel = Number(level);
    if (!Number.isFinite(numericLevel) || numericLevel < 1) {
        return '<span class="wos-furnace-level" title="Furnace level unavailable">—</span>';
    }
    if (numericLevel <= 30) {
        return '<span class="wos-furnace-base-icon" title="Furnace ' + numericLevel + '" aria-label="Furnace level ' + numericLevel + '">♨</span>';
    }
    const fcLevel = Math.max(1, Math.min(10, Math.ceil((numericLevel - 30) / 5)));
    const iconUrl = 'https://raw.githubusercontent.com/ferdinanflash/calc/main/images/furnace/fc-' + fcLevel + '.webp';
    return '<span class="wos-furnace-icon-wrap" title="Furnace ' + numericLevel + ' · FC' + fcLevel + '">' +
        '<img class="wos-furnace-icon" src="' + iconUrl + '" alt="FC' + fcLevel + '" width="30" height="30" loading="lazy" decoding="async"></span>';
}
function wosPersonalProfileForGameId(gameId) {
    if (!wosPowerSnapshot || !gameId) return null;
    const id = String(gameId).trim();
    return (wosPowerSnapshot.personalPower || []).find(p =>
        String(p.chiefId || p.chief_id || '').trim() === id) || null;
}
function wosPersonalPowerForGameId(gameId) {
    if (!wosPowerSnapshot || !gameId) return 0;
    const id = String(gameId).trim();
    for (const alliance of (wosPowerSnapshot.alliances || [])) {
        const member = (alliance.members || []).find(p =>
            String(p.chiefId || p.chief_id || '').trim() === id);
        if (member) return wosPlayerPowerValue(member);
    }
    const globalPlayer = (wosPowerSnapshot.personalPower || []).find(p =>
        String(p.chiefId || p.chief_id || '').trim() === id);
    return globalPlayer ? wosPlayerPowerValue(globalPlayer) : 0;
}
function handleAllianceRosterSort(value) {
    const next = value === 'personal_power' ? 'personal_power' : 'troops_power';
    if (next === 'personal_power' && !canViewSensitive()) {
        const select = document.getElementById('alliance-sort-by');
        if (select) select.value = 'troops_power';
        showToast('Login to sort by Personal Power.', 'warning');
        return;
    }
    allianceRosterSortBy = next;
    currentPage = 1;
    renderTable();
}

function wosAllianceMemberForGameId(gameId) {
    if (!wosPowerSnapshot || !gameId) return null;
    const id = String(gameId).trim();
    const alliances = wosPowerSnapshot.alliances || [];
    if (currentSelection === 'ALL') {
        for (const alliance of alliances) {
            const member = (alliance.members || []).find(p =>
                String(p.chiefId || p.chief_id || '').trim() === id);
            if (member) return member;
        }
        return null;
    }
    const alliance = alliances.find(a =>
        String(a.tag || '').toUpperCase() === String(currentSelection || '').toUpperCase());
    const members = alliance && Array.isArray(alliance.members) ? alliance.members : [];
    return members.find(p => String(p.chiefId || p.chief_id || '').trim() === id) || null;
}
function wosAlliancePowerCell(gameId) {
    const member = wosAllianceMemberForGameId(gameId);
    // The alliance roster snapshot can omit a chief temporarily (for example,
    // during an alliance transfer). The global personalPower index is also
    // populated from individual chief:<id> player-profile snapshots.
    const indexedPower = wosPersonalPowerForGameId(gameId);
    const memberPower = member ? wosPlayerPowerValue(member) : 0;
    const power = indexedPower > 0 ? indexedPower : memberPower;
    if (!member && !(indexedPower > 0)) return '<span class="wos-expedition-missing">—</span>';
    return '<strong class="wos-power-value">' + wosPowerFormat(power) + '</strong>';
}

function renderWosPowerBoard() {
    const container = document.getElementById('wos-power-board');
    if (container) {
        container.innerHTML = '';
        container.classList.add('hidden');
    }
}

// ================= LOAD & RENDER DATA =================
function showTableLoadingSkeleton() {
    isTableLoading = true;
    const tbody = document.getElementById('troops-table-body');
    const tableContainer = document.querySelector('.table-container');
    if (!tbody) return;
    if (tableContainer) tableContainer.setAttribute('aria-busy', 'true');
    const updatedEl = document.getElementById('last-updated-text');
    if (updatedEl) updatedEl.innerText = 'Loading latest data...';
    const skeletonColumns = (viewMode === 'LEGION' ? (isAdmin ? 8 : 7) : (isAdmin ? 7 : 6)) + (viewMode === 'ALLIANCE' ? 3 : 0);
    let rows = '';
    for (let i = 0; i < 6; i++) {
        rows += `<tr class="skeleton-row"><td colspan="${skeletonColumns}"><div class="skeleton-bar"></div></td></tr>`;
    }
    tbody.innerHTML = rows;

    const pagination = document.getElementById('pagination-controls');
    if (pagination) pagination.style.display = "none";
}

function updateLastUpdatedDisplay() {
    const el = document.getElementById('last-updated-text');
    if (!el) return;
    if (!lastUpdatedAt) {
        el.innerText = 'Last updated: —';
        return;
    }
    const h = String(lastUpdatedAt.getHours()).padStart(2, '0');
    const m = String(lastUpdatedAt.getMinutes()).padStart(2, '0');
    const s = String(lastUpdatedAt.getSeconds()).padStart(2, '0');
    el.innerText = `Last updated: ${h}:${m}:${s}`;
}

async function fetchData() {
    const client = getSupabase();
    if (!client) return;

    showTableLoadingSkeleton();

    try {
        if (viewMode === 'ALLIANCE') {
            // Alliance-level browsing is the shared player pool: same data for
            // both Battle Themes.
            let query = client.from('troops_power').select('*').order('troops_power', { ascending: false });
            if (currentSelection !== 'ALL') {
                query = query.eq('alliance', currentSelection);
            }
            const { data, error } = await query;
            if (error) throw error;

            // Global mode is exactly the five alliance rosters. Remove duplicate
            // roster records by alliance + Game ID so one player appears once.
            const allowedAlliances = new Set(['ARX', 'CAT', 'IDN', 'VNX', 'ZXC']);
            const seenRosterPlayers = new Set();
            loadedTroopsData = (data || []).filter(player => {
                const tag = String(player.alliance || '').trim().toUpperCase();
                if (currentSelection === 'ALL' && !allowedAlliances.has(tag)) return false;
                const identity = String(player.game_id || player.uid || player.id || '').trim();
                const key = tag + ':' + identity;
                if (seenRosterPlayers.has(key)) return false;
                seenRosterPlayers.add(key);
                return true;
            });
        } else {
            const frost = typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
            let legionQuery = client.from('troops_power').select('*');

            if (frost) {
                // Frostdragon Tyrant's roster is tracked entirely via the
                // frostdragon_role column, independent of `legion` (which stays
                // whatever it is for Tundra Arm League for this same player).
                legionQuery = legionQuery.eq('frostdragon_role', 'Battle');
            } else {
                legionQuery = legionQuery.eq('legion', currentSelection);
            }

            const { data, error } = await legionQuery;
            if (error) throw error;

            const roleField = frost ? 'frostdragon_role' : 'legion_role';
            loadedTroopsData = (data || []).sort((a, b) => {
                const rolePriority = frost ? { 'Battle': 1 } : { 'Battle': 1, 'Substitute': 2 };
                const priorityA = rolePriority[a[roleField]] || 99;
                const priorityB = rolePriority[b[roleField]] || 99;

                if (priorityA !== priorityB) {
                    return priorityA - priorityB;
                }
                return b.troops_power - a.troops_power;
            });
        }

        // Power is independent from roster data; never hold the roster render on this API.
        if (typeof loadWosPowerSnapshot === 'function') loadWosPowerSnapshot();

        // Capture the original rank (based on the sorted fetch order) so it stays
        // stable even when the user later searches, sorts, or paginates the table.
        loadedTroopsData.forEach((p, i) => { p.__rank = i + 1; });

        isTableLoading = false;
        const tableContainer = document.querySelector('.table-container');
        if (tableContainer) tableContainer.removeAttribute('aria-busy');
        // Display the newest persisted row timestamp, not the time this page
        // happened to fetch the data. Reopening the menu must not look like a sync.
        const persistedUpdateTimes = loadedTroopsData
            .map(player => Date.parse(player.updated_at || ''))
            .filter(timestamp => Number.isFinite(timestamp));
        lastUpdatedAt = persistedUpdateTimes.length
            ? new Date(Math.max(...persistedUpdateTimes))
            : null;
        renderTable();
        updateLastUpdatedDisplay();
    } catch (err) {
        isTableLoading = false;
        const tableContainer = document.querySelector('.table-container');
        if (tableContainer) tableContainer.removeAttribute('aria-busy');
        console.error("Error fetching data:", err);
        const message = err?.message || "Unable to connect to the database.";
        showTableError(message);
    }
}

function showTableError(message = "Unable to load data right now.") {
    const tbody = document.getElementById('troops-table-body');
    const pagination = document.getElementById('pagination-controls');
    if (pagination) pagination.style.display = "none";
    if (!tbody) return;

    // RANK…GAME ID + POWER + EXPEDITION TROOPS + PREF + CAN JOIN (+ STATUS if legion) (+ FDT task if frost) (+ ACTION if admin)
    let totalColumns = 9;
    if (viewMode === 'ALLIANCE') totalColumns += 3;
    if (viewMode === 'LEGION') totalColumns++;
    if (viewMode === 'LEGION' && typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') totalColumns++;
    if (isAdmin) totalColumns++;
    tbody.innerHTML = `
        <tr class="table-state-row table-error-row">
            <td colspan="${totalColumns}">
                <div class="table-state-content">
                    <div class="table-state-icon">⚠️</div>
                    <strong>Failed to load data</strong>
                    <span>${escapeHtml(message)}</span>
                    <button class="btn-apply table-retry-btn" type="button" onclick="fetchData()">Retry</button>
                </div>
            </td>
        </tr>`;
}


// ================= GUEST MASKING (Game ID + Troops Power) =================
// Guests see these two columns masked; staff and verified players see them.
function updateSensitiveUiState() {
    const locked = !canViewSensitive();
    ['game_id', 'troops_power'].forEach(f => {
        const th = document.getElementById('sort-arrow-' + f)?.closest('th');
        if (th) th.classList.toggle('sort-locked', locked);
    });
    const search = document.getElementById('search-input');
    if (search) {
        search.placeholder = locked ? '🔍 Search nickname...' : '🔍 Search nickname or Game ID...';
    }
}

// ================= SEARCH / SORT / PAGINATION HELPERS =================
function getDisplayData() {
    let data = [...loadedTroopsData];

    if (searchQuery) {
        const canSearchId = canViewSensitive();
        data = data.filter(p =>
            (p.nickname || '').toLowerCase().includes(searchQuery) ||
            (canSearchId && String(p.game_id || '').toLowerCase().includes(searchQuery))
        );
    }

    // can_join: treat null/undefined as true (pre-migration rows)
    if (canJoinFilter === 'yes') {
        data = data.filter(p => p.can_join !== false);
    } else if (canJoinFilter === 'no') {
        data = data.filter(p => p.can_join === false);
    }

    if (typeof isFdtAllianceFilterActive === 'function' && isFdtAllianceFilterActive()) {
        data = getFdtAllianceScoped(data);
    }

    if ((viewMode === 'ALLIANCE' || viewMode === 'LEGION') && (allianceRosterSortBy === 'troops_power' || (allianceRosterSortBy === 'personal_power' && canViewSensitive()))) {
        data.sort((a, b) => {
            const powerA = allianceRosterSortBy === 'personal_power' ? wosPersonalPowerForGameId(a.game_id) : (Number(a.troops_power) || 0);
            const powerB = allianceRosterSortBy === 'personal_power' ? wosPersonalPowerForGameId(b.game_id) : (Number(b.troops_power) || 0);
            return powerB - powerA || String(a.nickname || '').localeCompare(String(b.nickname || ''));
        });
    } else {
        const sortLocked = !canViewSensitive() && (currentSortField === 'game_id' || currentSortField === 'troops_power');
        if (currentSortField && !sortLocked) {
            data.sort((a, b) => {
                let valA = a[currentSortField];
                let valB = b[currentSortField];
                if (currentSortField === 'troops_power') {
                    valA = Number(valA) || 0;
                    valB = Number(valB) || 0;
                } else if (currentSortField === 'can_join') {
                    valA = a.can_join === false ? 0 : 1;
                    valB = b.can_join === false ? 0 : 1;
                } else {
                    valA = (valA || '').toString().toLowerCase();
                    valB = (valB || '').toString().toLowerCase();
                }
                if (valA < valB) return currentSortDirection === 'asc' ? -1 : 1;
                if (valA > valB) return currentSortDirection === 'asc' ? 1 : -1;
                return 0;
            });
        }
    }

    return data;
}

// ---------- RESET JOIN CHECK ----------
// Tombol per aliansi: menghapus (un-check) status centang Can Join semua pemain di aliansi yang sedang dibuka.
// Nilai hasil reset: false = tanpa centang (tampil "No"). Ubah ke true bila ingin reset = centang semua.
const JOIN_RESET_VALUE = false;

/** Tampilkan tombol Reset Join Check hanya di halaman satu aliansi, untuk staff yang boleh mengedit aliansi itu. */
function updateResetJoinCheckBtn() {
    const btn = document.getElementById('reset-join-check-btn');
    if (!btn) return;
    const show = isAdmin && viewMode === 'ALLIANCE' && currentSelection && currentSelection !== 'ALL' && canEditAlliance(currentSelection);
    document.getElementById('bulk-join-btn')?.classList.toggle('hidden', !show);
    btn.classList.toggle('hidden', !show);
    if (show) btn.textContent = `↺ Reset Join Check (${currentSelection})`;
}

async function resetJoinCheck() {
    if (!isAdmin || viewMode !== 'ALLIANCE' || !currentSelection || currentSelection === 'ALL') return;
    const alliance = currentSelection;
    if (!canEditAlliance(alliance)) {
        showToast("You don't have permission to edit this alliance.", "warning");
        return;
    }
    const target = JOIN_RESET_VALUE;
    const affected = loadedTroopsData.filter(p => p.alliance === alliance && (p.can_join !== false) !== target);
    if (!affected.length) {
        showToast(target ? `All ${alliance} players are already checked.` : `No checked Can Join in ${alliance}.`, "info");
        return;
    }
    const ok = await showCustomConfirmAsync(
        target
            ? `Check Can Join for ${affected.length} player(s) in ${alliance}?`
            : `Reset Join Check for ${alliance}? ${affected.length} player(s) will be unchecked (Can Join = No). This cannot be undone.`,
        '#f59e0b');
    if (!ok) return;
    const client = getSupabase();
    if (!client) return;
    const btn = document.getElementById('reset-join-check-btn');
    if (btn) btn.disabled = true;
    try {
        let q = client.from('troops_power')
            .update({ can_join: target, updated_at: new Date().toISOString() })
            .eq('alliance', alliance);
        q = target ? q.eq('can_join', false) : q.or('can_join.is.null,can_join.eq.true');
        const { error } = await q;
        if (error) throw error;
        loadedTroopsData.forEach(p => { if (p.alliance === alliance) p.can_join = target; });
        showToast(`Join Check reset for ${alliance} (${affected.length} player(s)).`, "success");
        renderTable();
    } catch (e) {
        console.warn('resetJoinCheck failed', e);
        showToast("Failed to reset Join Check: " + (e && e.message ? e.message : e), "error");
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ================= BULK JOIN CHECK (popup centang Can Join banyak pemain) =================
// bulkJoinChecked = keadaan centang di popup; yang disimpan hanya pemain yang centangnya berubah.
let bulkJoinAlliance = '';
let bulkJoinPlayers = [];
const bulkJoinChecked = new Set();

function openBulkJoinModal() {
    if (!isAdmin || viewMode !== 'ALLIANCE' || isTableLoading || !currentSelection || currentSelection === 'ALL') return;
    if (!canEditAlliance(currentSelection)) {
        showToast("You don't have permission to edit this alliance.", "warning");
        return;
    }
    bulkJoinAlliance = currentSelection;
    bulkJoinPlayers = loadedTroopsData
        .filter(p => p.alliance === bulkJoinAlliance)
        .sort((a, b) => (Number(b.troops_power) || 0) - (Number(a.troops_power) || 0));
    if (!bulkJoinPlayers.length) { showToast(`No players in ${bulkJoinAlliance}.`, 'info'); return; }
    bulkJoinChecked.clear();
    bulkJoinPlayers.forEach(p => { if (p.can_join !== false) bulkJoinChecked.add(String(p.id)); });
    document.getElementById('bulk-join-target-label').innerText = bulkJoinAlliance;
    document.getElementById('bulk-join-search').value = '';
    filterBulkJoinPlayers();
    document.getElementById('bulk-join-modal').classList.remove('hidden');
}

function closeBulkJoinModal() {
    document.getElementById('bulk-join-modal').classList.add('hidden');
    bulkJoinChecked.clear();
    bulkJoinPlayers = [];
}

function getBulkJoinShown() {
    const q = document.getElementById('bulk-join-search').value.trim().toLowerCase();
    if (!q) return bulkJoinPlayers;
    return bulkJoinPlayers.filter(p => `${p.nickname || ''} ${p.game_id || ''}`.toLowerCase().includes(q));
}

function getBulkJoinChanges() {
    const check = [], uncheck = [];
    bulkJoinPlayers.forEach(p => {
        const next = bulkJoinChecked.has(String(p.id));
        if (next !== (p.can_join !== false)) (next ? check : uncheck).push(p.id);
    });
    return { check, uncheck };
}

function filterBulkJoinPlayers() {
    const shown = getBulkJoinShown();
    const list = document.getElementById('bulk-join-list');
    const scrollTop = list.scrollTop;
    list.innerHTML = shown.length === 0
        ? '<div class="bulk-remove-empty">No players match.</div>'
        : shown.map(p => {
            const id = escapeHtml(String(p.id));
            return `<label class="bulk-remove-item">
                <input type="checkbox" value="${id}" ${bulkJoinChecked.has(String(p.id)) ? 'checked' : ''} onchange="onBulkJoinToggle(this)">
                <span class="bulk-remove-name" data-no-i18n>${escapeHtml(p.nickname)}</span>
                <span class="bulk-remove-meta" data-no-i18n>${escapeHtml(p.game_id)} · ${(Number(p.troops_power) || 0).toLocaleString('id-ID')}</span>
            </label>`;
        }).join('');
    list.scrollTop = scrollTop;
    updateBulkJoinSummary();
}

function onBulkJoinToggle(cb) {
    if (cb.checked) bulkJoinChecked.add(cb.value); else bulkJoinChecked.delete(cb.value);
    updateBulkJoinSummary();
}

function toggleBulkJoinAll(checked) {
    getBulkJoinShown().forEach(p => {
        if (checked) bulkJoinChecked.add(String(p.id)); else bulkJoinChecked.delete(String(p.id));
    });
    filterBulkJoinPlayers();
}

function updateBulkJoinSummary() {
    document.getElementById('bulk-join-count').innerText = `${bulkJoinChecked.size} / ${bulkJoinPlayers.length} can join`;
    const { check, uncheck } = getBulkJoinChanges();
    const changes = check.length + uncheck.length;
    const btn = document.getElementById('bulk-join-submit-btn');
    btn.disabled = changes === 0;
    btn.innerText = changes ? `Save Changes (${changes})` : 'Save Changes';
    const shown = getBulkJoinShown();
    const selected = shown.filter(p => bulkJoinChecked.has(String(p.id))).length;
    const all = document.getElementById('bulk-join-select-all');
    all.checked = shown.length > 0 && selected === shown.length;
    all.indeterminate = selected > 0 && selected < shown.length;
}

async function submitBulkJoin() {
    const alliance = bulkJoinAlliance;
    if (!isAdmin || !alliance || !canEditAlliance(alliance)) return;
    const client = getSupabase();
    if (!client) return;
    const { check, uncheck } = getBulkJoinChanges();
    if (!check.length && !uncheck.length) return;
    const btn = document.getElementById('bulk-join-submit-btn');
    btn.disabled = true;
    let saved = 0;
    try {
        for (const [value, ids] of [[true, check], [false, uncheck]]) {
            for (let i = 0; i < ids.length; i += 100) {
                // .select() memastikan jumlah baris yang benar-benar berubah (RLS bisa menolak tanpa error).
                const { data, error } = await client.from('troops_power')
                    .update({ can_join: value, updated_at: new Date().toISOString() })
                    .eq('alliance', alliance)
                    .in('id', ids.slice(i, i + 100))
                    .select('id');
                if (error) throw error;
                const done = new Set((data || []).map(row => String(row.id)));
                loadedTroopsData.forEach(p => { if (done.has(String(p.id))) p.can_join = value; });
                saved += done.size;
            }
        }
        if (saved < check.length + uncheck.length) {
            throw new Error(`Only ${saved} of ${check.length + uncheck.length} players were updated.`);
        }
        closeBulkJoinModal();
        showToast(`Join Check saved for ${alliance} (${saved} player(s)).`, 'success');
    } catch (e) {
        console.warn('submitBulkJoin failed', e);
        showToast('Failed to save Join Check: ' + (e && e.message ? e.message : e), 'error');
        if (bulkJoinPlayers.length) updateBulkJoinSummary(); // sisa perubahan bisa disimpan ulang
    } finally {
        renderTable();
    }
}

function handleCanJoinFilter(value) {
    canJoinFilter = value || '';
    currentPage = 1;
    renderTable();
}

/** Toggle can_join for a player from the table checkbox (alliance staff). */
async function togglePlayerCanJoin(id, checked, checkboxEl) {
    if (!isAdmin) return;
    const player = loadedTroopsData.find(p => Number(p.id) === Number(id) || String(p.id) === String(id));
    if (!player) return;
    if (!canEditAlliance(player.alliance)) {
        showToast("You don't have permission to edit this player.", "warning");
        if (checkboxEl) checkboxEl.checked = player.can_join !== false;
        return;
    }
    const client = getSupabase();
    if (!client) return;

    const next = !!checked;
    const prev = player.can_join !== false;

    // Optimistic UI: update label immediately
    const labelSpan = checkboxEl
        ? (checkboxEl.closest('label') || checkboxEl.parentElement)?.querySelector('.can-join-label')
        : null;
    if (labelSpan) {
        labelSpan.textContent = next ? 'Yes' : 'No';
        labelSpan.classList.toggle('can-join-yes', next);
        labelSpan.classList.toggle('can-join-no', !next);
    }
    if (checkboxEl) checkboxEl.disabled = true;

    const { error } = await client.from('troops_power')
        .update({ can_join: next, updated_at: new Date().toISOString() })
        .eq('id', id);

    if (checkboxEl) checkboxEl.disabled = false;

    if (error) {
        showToast("Failed to update Can Join: " + error.message, "error");
        // Revert optimistic UI
        if (checkboxEl) checkboxEl.checked = prev;
        if (labelSpan) {
            labelSpan.textContent = prev ? 'Yes' : 'No';
            labelSpan.classList.toggle('can-join-yes', prev);
            labelSpan.classList.toggle('can-join-no', !prev);
        }
        return;
    }
    player.can_join = next;
    showToast(next ? `${player.nickname} can join.` : `${player.nickname} marked as cannot join.`, "success");
    // If a Can Join filter is active, row may need to leave/enter the view
    if (canJoinFilter) renderTable();
}

let searchDebounceId = null;
function handleSearchInput(value) {
    clearTimeout(searchDebounceId);
    searchDebounceId = setTimeout(() => {
        searchQuery = value.trim().toLowerCase();
        currentPage = 1;
        renderTable();
    }, 200);
}

function handleSortClick(field) {
    if (!canViewSensitive() && (field === 'game_id' || field === 'troops_power')) {
        showToast("Login to use this.", "warning");
        return;
    }
    if (currentSortField === field) {
        currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
        currentSortField = field;
        currentSortDirection = 'asc';
    }
    currentPage = 1;
    updateSortArrows();
    renderTable();
}

function updateSortArrows() {
    ['alliance', 'nickname', 'game_id', 'troops_power', 'preferred_time', 'can_join'].forEach(f => {
        const el = document.getElementById('sort-arrow-' + f);
        if (!el) return;
        el.innerText = (f === currentSortField) ? (currentSortDirection === 'asc' ? '▲' : '▼') : '';
    });
}

function goToPrevPage() {
    if (currentPage > 1) {
        currentPage--;
        renderTable();
    }
}

function goToNextPage() {
    const totalPages = Math.max(1, Math.ceil(getDisplayData().length / PAGE_SIZE));
    if (currentPage < totalPages) {
        currentPage++;
        renderTable();
    }
}

function updatePaginationControls(totalItems) {
    const controls = document.getElementById('pagination-controls');
    const info = document.getElementById('pagination-info');
    const prevBtn = document.getElementById('pagination-prev-btn');
    const nextBtn = document.getElementById('pagination-next-btn');
    if (!controls || !info || !prevBtn || !nextBtn) return;

    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));

    if (totalItems <= PAGE_SIZE) {
        controls.style.display = "none";
        return;
    }

    controls.style.display = "flex";
    info.innerText = `Page ${currentPage} of ${totalPages}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;
}

function renderTable() {
    const tbody = document.getElementById('troops-table-body');
    const thAction = document.getElementById('th-action');
    if (!tbody) return;
    tbody.innerHTML = "";

    if (thAction) {
        thAction.style.display = isAdmin ? "table-cell" : "none";
    }
    updateSensitiveUiState();
    updateResetJoinCheckBtn();
    const allianceSortWrap = document.getElementById('alliance-sort-wrap');
    const allianceSortSelect = document.getElementById('alliance-sort-by');
    if (allianceSortWrap) allianceSortWrap.classList.toggle('hidden', viewMode !== 'ALLIANCE' && viewMode !== 'LEGION');
    if (allianceSortSelect) {
        allianceSortSelect.value = allianceRosterSortBy;
        const personalOption = allianceSortSelect.querySelector('option[value="personal_power"]');
        if (personalOption) personalOption.disabled = !canViewSensitive();
    }
    renderWosPowerBoard();
    // Tampilan Legion punya susunan kolom berbeda, jadi lebarnya diatur terpisah di style.css.
    document.getElementById('troops-table-body')?.closest('.table-container')?.classList.toggle('roster-legion', viewMode === 'LEGION');
    const showMergedWosColumns = viewMode === 'ALLIANCE';
    ['th-player-power', 'th-furnace', 'th-alliance-rank'].forEach(id => {
        const th = document.getElementById(id);
        if (th) th.style.display = showMergedWosColumns ? 'table-cell' : 'none';
    });

    const taskHeader = document.getElementById('th-frostdragon-task');
    if (taskHeader) taskHeader.style.display = (viewMode === 'LEGION' && typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') ? 'table-cell' : 'none';
    if (typeof updateFdtAllianceFilterUi === 'function') updateFdtAllianceFilterUi();

    if (viewMode === 'LEGION') {
        const roleField = (typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') ? 'frostdragon_role' : 'legion_role';
        const countBattle = loadedTroopsData.filter(p => p[roleField] === 'Battle').length;
        const countSub = loadedTroopsData.filter(p => p[roleField] === 'Substitute').length;

        document.getElementById('count-battle').innerText = countBattle;
        document.getElementById('count-substitute').innerText = countSub;
    }

    // ================= DINAMIS RENDER KOTAK RINGKASAN POWER =================
    const summaryBoxContainer = document.getElementById('dynamic-summary-cards');
    summaryBoxContainer.innerHTML = "";

    const sortedByPower = [...loadedTroopsData].sort((a, b) => b.troops_power - a.troops_power);

    const hideSummary = HIDE_SUMMARY_FOR_GUESTS && !canViewSensitive();
    if (hideSummary) {
        summaryBoxContainer.style.gridTemplateColumns = "1fr";
        summaryBoxContainer.innerHTML = `<div style="padding: 12px; background: #111827; border: 1px dashed #334155; border-radius: 10px; text-align: center; color: #8a8d98; font-size: 0.85rem;">🔒 Login to see Troops Power totals.</div>`;
    } else if (viewMode === 'LEGION') {
        const roleField = (typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') ? 'frostdragon_role' : 'legion_role';
        // When "View by Alliance" is active (Frostdragon), the power cards follow the selected alliance.
        const summaryData = (typeof getFdtAllianceScoped === 'function') ? getFdtAllianceScoped(loadedTroopsData) : loadedTroopsData;
        const summarySorted = [...summaryData].sort((a, b) => b.troops_power - a.troops_power);
        const top20 = summarySorted.slice(0, 20).reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const battle = summaryData.filter(p => p[roleField] === 'Battle').reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const sub = summaryData.filter(p => p[roleField] === 'Substitute').reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);

        const isFdtSummary = roleField === 'frostdragon_role'; // Frostdragon has no substitutes
        summaryBoxContainer.style.gridTemplateColumns = isFdtSummary ? "repeat(2, 1fr)" : "repeat(3, 1fr)";
        summaryBoxContainer.innerHTML = `
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Top 20 Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #f59e0b;">${top20.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(34, 197, 94, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Battle Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #4ade80;">${battle.toLocaleString('de-DE')}</div>
            </div>
            ${isFdtSummary ? '' : `
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Substitute Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #3b82f6;">${sub.toLocaleString('de-DE')}</div>
            </div>
            `}
        `;
    } else if (currentSelection !== 'ALL') {
        const top20 = sortedByPower.slice(0, 20).reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const total = loadedTroopsData.reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const totalPlayers = loadedTroopsData.length;

        summaryBoxContainer.style.gridTemplateColumns = "repeat(3, 1fr)";
        summaryBoxContainer.innerHTML = `
            <div style="padding: 12px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.75rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 4px;">Top 20 Troops Power</div>
                <div style="font-size: 1.25rem; font-weight: 900; color: #f59e0b;">${top20.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 12px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.75rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 4px;">Total Troops Power</div>
                <div style="font-size: 1.25rem; font-weight: 900; color: #3b82f6;">${total.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 12px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(244, 114, 182, 0.45); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.75rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 4px;">Total Players</div>
                <div style="font-size: 1.25rem; font-weight: 900; color: #f472b6;">${totalPlayers.toLocaleString('en-US')}</div>
            </div>
        `;
    } else {
        const top20 = sortedByPower.slice(0, 20).reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const top50 = sortedByPower.slice(0, 50).reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const top100 = sortedByPower.slice(0, 100).reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const allState = loadedTroopsData.reduce((sum, p) => sum + (Number(p.troops_power) || 0), 0);
        const totalPlayers = loadedTroopsData.length;

        summaryBoxContainer.style.gridTemplateColumns = "repeat(2, 1fr)";
        summaryBoxContainer.innerHTML = `
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(245, 158, 11, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Top 20 Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #f59e0b;">${top20.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(59, 130, 246, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Top 50 Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #3b82f6;">${top50.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(168, 85, 247, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Top 100 Troops Power</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #a855f7;">${top100.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(34, 197, 94, 0.4); border-radius: 10px; text-align: center;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">All Troops Power in this State</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #4ade80;">${allState.toLocaleString('de-DE')}</div>
            </div>
            <div style="padding: 10px; background: linear-gradient(135deg, #1e2230 0%, #111827 100%); border: 1px solid rgba(244, 114, 182, 0.45); border-radius: 10px; text-align: center; grid-column: 1 / -1;">
                <div style="font-size: 0.7rem; color: #8a8d98; font-weight: 600; text-transform: uppercase; margin-bottom: 3px;">Total Players</div>
                <div style="font-size: 1.1rem; font-weight: 900; color: #f472b6;">${totalPlayers.toLocaleString('en-US')}</div>
            </div>
        `;
    }
    // =========================================================

    // RANK + ALLIANCE + NICKNAME + GAME ID + POWER + EXPEDITION TROOPS + PREF TIME + CAN JOIN = 8 base
    let totalColumns = 9;
    if (viewMode === 'ALLIANCE') totalColumns += 2;
    if (viewMode === 'LEGION') totalColumns++;
    if (viewMode === 'LEGION' && typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') totalColumns++; // FDT task
    if (isAdmin) totalColumns++;

    if (loadedTroopsData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${totalColumns}" style="padding: 20px; color: #8a8d98;">No player data available.</td></tr>`;
        updatePaginationControls(0);
        return;
    }

    // Apply search filter + custom sort (if any) on top of the loaded data
    const displayData = getDisplayData();

    if (displayData.length === 0) {
        tbody.innerHTML = `<tr><td colspan="${totalColumns}" style="padding: 20px; color: #8a8d98;">No players match your search or filter.</td></tr>`;
        updatePaginationControls(0);
        return;
    }

    // Clamp current page in case the filtered set got smaller
    const totalPages = Math.max(1, Math.ceil(displayData.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;

    const pageData = displayData.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

    pageData.forEach((player) => {
        const row = document.createElement('tr');
        const formattedPower = (Number(player.troops_power) > 0 ? Number(player.troops_power) : 1).toLocaleString('de-DE');
        const rank = player.__rank || '-';
        const playerId = Number(player.id); // numeric, safe to inline into onclick

        // Everything below comes from the database (which anyone with write
        // access could have populated), so it's escaped before being placed
        // into innerHTML or into a quoted onclick="...", to prevent stored XSS.
        const safeAlliance = escapeHtml(player.alliance);
        const safeNickname = escapeHtml(player.nickname);
        const safeGameId = escapeHtml(player.game_id);
        const safePrefTime = escapeHtml(player.preferred_time || '-');
        const currentRoleField = (typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') ? 'frostdragon_role' : 'legion_role';
        const safeLegionRole = escapeHtml(player[currentRoleField]);

        const frostTaskOptions = (typeof FDT_TASKS !== 'undefined') ? FDT_TASKS : ['Rally Captain', 'Tyrant Candidate', 'Capital Reinforcer', 'Spire Life', 'Spire Shield', 'Spire Dragonbane', 'Spire Blade', 'Dragonite Collector', 'Capital Defense', 'Alliance A', 'Alliance B'];
        const isFrostView = typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
        const selectedFdtTasks = typeof parseFdtTasks === 'function' ? parseFdtTasks(player.frostdragon_task) : String(player.frostdragon_task || '').split(',').map(t => t.trim()).filter(Boolean);
        const taskChips = typeof formatFdtTaskChips === 'function' ? formatFdtTaskChips(player.frostdragon_task) : escapeHtml(player.frostdragon_task || '—');
        const fdtDisabled = typeof fdtSettings !== "undefined" && fdtSettings.locked ? 'disabled' : '';
        const taskPicker = isAdmin ? `<details class="fdt-task-picker" ${fdtDisabled ? '' : ''}><summary ${fdtDisabled ? 'aria-disabled="true"' : ''}>Select tasks (${selectedFdtTasks.length})</summary><div class="fdt-task-options">${frostTaskOptions.map(t => `<label><input type="checkbox" value="${t}" ${selectedFdtTasks.includes(t) ? 'checked' : ''} ${fdtDisabled} onchange="toggleFrostdragonTask(${playerId}, '${t}', this.checked)"><span>${t}</span></label>`).join('')}</div></details>` : '';
        const taskCellHtml = (viewMode === 'LEGION' && isFrostView) ? `<td data-label="Frostdragon Task"><div class="fdt-task-cell"><div id="fdt-task-chips-${playerId}" class="fdt-task-chips">${taskChips}</div>${taskPicker}</div></td>` : '';
        let statusCellHtml = '';
        if (viewMode === 'LEGION') {
            const isBattle = player[currentRoleField] === 'Battle';
            const frost = typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
            const badgeStyle = isBattle 
                ? 'background: rgba(34, 197, 94, 0.2); border: 1px solid #22c55e; color: #4ade80;'
                : 'background: rgba(245, 158, 11, 0.2); border: 1px solid #f59e0b; color: #fbbf24;';
            
            const swordSvgIcon = `
                <svg class="clash-svg" viewBox="0 0 100 100" style="width: 16px; height: 16px; margin-right: 4px; color:#22c55e;">
                    <use href="#clash-sword-icon"></use>
                </svg>`;

            const badgeLabel = isBattle ? `${swordSvgIcon} Battle` : (frost ? '' : '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#alliance-shield-icon"></use></svg> Substitute');

            statusCellHtml = `<td data-label="Status"><span style="padding: 3px 8px; border-radius: 6px; font-weight: bold; font-size: 0.75rem; display: inline-flex; align-items: center; ${badgeStyle}">${badgeLabel}</span></td>`;
        }

        let actionCellHtml = '';
        if (isAdmin) {
            if (viewMode === 'ALLIANCE') {
                if (canEditAlliance(player.alliance)) {
                    actionCellHtml = `<td data-label="Action">
                        <div style="display:flex; gap:6px; justify-content:center;">
                            <button class="btn-apply js-edit-player" style="background:#f59e0b; padding: 3px 8px; font-size: 0.7rem; animation: none;" data-id="${playerId}">Edit</button>
                            <button class="btn-apply btn-danger js-delete-player" style="padding: 3px 8px; font-size: 0.7rem;" data-id="${playerId}">Delete</button>
                        </div>
                    </td>`;
                } else {
                    // Signed in, but this staff member's role doesn't cover this
                    // player's alliance — show the column with no actions.
                    actionCellHtml = `<td data-label="Action" style="color:#4b5563; text-align:center;">—</td>`;
                }
            } else {
                if (canManageLegion(currentSelection)) {
                    actionCellHtml = `<td data-label="Action">
                        <div style="display:flex; gap:6px; justify-content:center;">
                            <button class="btn-apply js-toggle-role" style="background:#3b82f6; padding: 3px 8px; font-size: 0.7rem; animation: none;" data-id="${playerId}" data-role="${safeLegionRole}">Switch Role</button>
                            <button class="btn-apply btn-danger js-remove-legion" style="padding: 3px 8px; font-size: 0.7rem;" data-id="${playerId}">Remove</button>
                        </div>
                    </td>`;
                } else {
                    actionCellHtml = `<td data-label="Action" style="color:#4b5563; text-align:center;">—</td>`;
                }
            }
        }

        // Warna unik untuk setiap aliansi pada kolom tabel
        let allianceTextColor = '#3b82f6';
        if (player.alliance === 'ARX') allianceTextColor = '#f59e0b';
        else if (player.alliance === 'IDN') allianceTextColor = '#22c55e';
        else if (player.alliance === 'VNX') allianceTextColor = '#a855f7';
        else if (player.alliance === 'ZXC') allianceTextColor = '#ef4444';
        else if (player.alliance === 'CAT') allianceTextColor = '#ec4899';

        const canJoin = player.can_join !== false;
        const canToggleJoin = isAdmin && canEditAlliance(player.alliance);
        const canJoinCell = canToggleJoin
            ? `<td data-label="Can Join" class="can-join-cell"><label class="can-join-toggle" title="Toggle Can Join"><input type="checkbox" ${canJoin ? 'checked' : ''} onchange="togglePlayerCanJoin(${playerId}, this.checked, this)"><span class="can-join-label ${canJoin ? 'can-join-yes' : 'can-join-no'}">${canJoin ? 'Yes' : 'No'}</span></label></td>`
            : `<td data-label="Can Join"><span class="can-join-badge ${canJoin ? 'can-join-yes' : 'can-join-no'}">${canJoin ? 'Yes' : 'No'}</span></td>`;

        row.innerHTML = `
            <td data-label="Rank"><strong style="color: ${rank !== '-' && rank <= 20 ? '#f59e0b' : '#f1f5f9'};">#${rank}</strong></td>
            <td data-label="Alliance"><span style="background: #1e2230; padding: 2px 8px; border-radius: 4px; font-weight: bold; color: ${allianceTextColor}; border: 1px solid ${allianceTextColor}40;">${safeAlliance}</span></td>
            <td data-label="Nickname"><strong>${safeNickname}</strong></td>
            <td data-label="Game ID">${canViewSensitive()
                ? `<span class="js-copy-gameid" style="cursor:pointer; color:#3b82f6; text-decoration:underline;" data-gameid="${safeGameId}">${safeGameId}</span>`
                : `<span class="masked-value" title="Login to view">${MASKED_TEXT}</span>`}</td>
            <td data-label="Expedition Troops">${wosExpeditionCellForGameId(player.game_id)}</td>
            <td data-label="Heroes">${wosHeroesButton(player.game_id)}</td>
            ${viewMode === 'ALLIANCE' ? (() => {
                const statsMember = wosAllianceMemberForGameId(player.game_id);
                const profileStats = wosPersonalProfileForGameId(player.game_id);
                const furnaceLevel = statsMember?.furnaceLevel ?? statsMember?.furnace_level ?? profileStats?.furnaceLevel ?? profileStats?.furnace_level ?? null;
                const rankValue = statsMember?.allianceRank ?? statsMember?.alliance_rank ?? profileStats?.allianceRank ?? profileStats?.alliance_rank;
                const rankLabel = rankValue ? String(rankValue) : '—';
                return '<td data-label="Player Power">' + wosAlliancePowerCell(player.game_id) + '</td>' +
                    '<td data-label="Furnace" class="wos-furnace-cell">' + wosFurnaceCellHtml(furnaceLevel) + '</td>' +
                    '<td data-label="Alliance Rank"><span class="wos-alliance-rank">' + escapeHtml(rankLabel) + '</span></td>';
            })() : ''}
            <td data-label="Troops Power">${canViewSensitive()
                ? `<strong style="color: #22c55e;">${formattedPower}</strong>`
                : `<span class="masked-value" title="Login to view">${MASKED_TEXT}</span>`}</td>
            <td data-label="Pref. Time"><span style="color: #f59e0b; font-weight: 600;">${safePrefTime}</span></td>
            ${canJoinCell}
            ${taskCellHtml}
            ${statusCellHtml}
            ${actionCellHtml}
        `;

        tbody.appendChild(row);
    });

    updatePaginationControls(displayData.length);
}

// ================= PLAYER MODAL & EDIT =================
