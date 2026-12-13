function resetTableControls() {
    searchQuery = '';
    currentSortField = null;
    currentSortDirection = 'asc';
    currentPage = 1;
    const searchInput = document.getElementById('search-input');
    if (searchInput) searchInput.value = '';
    fdtAllianceFilter = '';
    const allianceFilter = document.getElementById('fdt-alliance-filter');
    if (allianceFilter) allianceFilter.value = '';
    updateSortArrows();
}

function showIdnAllianceMenu() {
    const mapPage = document.getElementById('3475-map-page');
    if (mapPage) mapPage.classList.add('hidden');
    document.getElementById('alliance-menu-page').classList.add('hidden');
    document.getElementById('troops-table-page').classList.add('hidden');
    document.getElementById('foundry-page').classList.add('hidden');
    document.getElementById('idn-alliance-menu-page').classList.remove('hidden');
}

function selectAlliance(alliance) {
    const mapPage = document.getElementById('3475-map-page');
    if (mapPage) mapPage.classList.add('hidden');
    viewMode = 'ALLIANCE';
    currentSelection = alliance;
    resetTableControls();
    document.getElementById('alliance-menu-page').classList.add('hidden');
    const idnMenu = document.getElementById('idn-alliance-menu-page');
    if (idnMenu) idnMenu.classList.add('hidden');
    document.getElementById('troops-table-page').classList.remove('hidden');
    // Pastikan halaman Foundry ditutup saat berpindah ke IDN Troops Power.
    const foundryPage = document.getElementById('foundry-page');
    if (foundryPage) foundryPage.classList.add('hidden');

    document.getElementById('th-status').style.display = "none";
    document.getElementById('legion-counter-bar').style.display = "none";

    // Only show "+ Add Player Power" if this staff member can actually add
    // to the selected alliance (or has at least one editable alliance when
    // viewing the combined "ALL" list).
    const myAlliances = getMyEditableAlliances();
    const canAddHere = alliance === 'ALL' ? myAlliances.length > 0 : myAlliances.includes(alliance);
    document.getElementById('add-entry-btn').style.display = canAddHere ? "inline-block" : "none";
    document.getElementById('add-legion-member-btn').style.display = "none";
    document.getElementById('bulk-assign-top-btn').style.display = "none";
    document.getElementById('bulk-remove-top-btn').style.display = "none";

    const titleEl = document.getElementById('selected-alliance-title');
    if (alliance === 'ALL') {
        titleEl.innerText = "All Troops Power (Global)";
    } else {
        titleEl.innerText = `${alliance} Alliance Troops Power`;
    }

    if (typeof syncFdtUi === 'function') syncFdtUi();
    fetchData();
}

function selectLegion(legionName) {
    const mapPage = document.getElementById('3475-map-page');
    if (mapPage) mapPage.classList.add('hidden');
    if (typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon') {
        legionName = 'Legion 1';
    }

    // Tundra Arm League: Legion 1/2 memakai sistem Foundry (peta, fase, role) — bukan tabel biasa.
    const isFdtTheme = typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
    if (!isFdtTheme && typeof openTundraFoundry === 'function') {
        viewMode = 'LEGION';
        currentSelection = legionName;
        openTundraFoundry(legionName);
        return;
    }

    viewMode = 'LEGION';
    currentSelection = legionName;
    resetTableControls();
    document.getElementById('alliance-menu-page').classList.add('hidden');
    const idnMenu = document.getElementById('idn-alliance-menu-page');
    if (idnMenu) idnMenu.classList.add('hidden');
    document.getElementById('troops-table-page').classList.remove('hidden');

    document.getElementById('th-status').style.display = "table-cell";
    document.getElementById('legion-counter-bar').style.display = "flex";
    document.getElementById('add-entry-btn').style.display = "none";

    document.getElementById('add-legion-member-btn').style.display = canManageLegion(legionName) ? "inline-block" : "none";
    document.getElementById('bulk-assign-top-btn').style.display = canManageLegion(legionName) ? "inline-block" : "none";
    document.getElementById('bulk-remove-top-btn').style.display = canManageLegion(legionName) ? "inline-block" : "none";

    document.getElementById('selected-alliance-title').innerText = isFdtTheme ? 'FDT Roster' : `${legionName} Official Roster`;

    if (typeof syncFdtUi === 'function') syncFdtUi();
    fetchData();
}

function showAllianceMenu() {
    const mapPage = document.getElementById('3475-map-page');
    if (mapPage) mapPage.classList.add('hidden');
    document.getElementById('troops-table-page').classList.add('hidden');
    const foundryPage = document.getElementById('foundry-page');
    if (foundryPage) foundryPage.classList.add('hidden');
    const idnMenu = document.getElementById('idn-alliance-menu-page');
    if (idnMenu) idnMenu.classList.add('hidden');
    document.getElementById('alliance-menu-page').classList.remove('hidden');
    if (typeof syncFdtUi === 'function') syncFdtUi();
}

// ================= SCHEDULE MANAGEMENT =================


// ================= 3475 STATE MAP =================
function open3475Map() {
    ['alliance-menu-page','idn-alliance-menu-page','troops-table-page','foundry-page'].forEach((id) => {
        const page = document.getElementById(id);
        if (page) page.classList.add('hidden');
    });
    const mapPage = document.getElementById('3475-map-page');
    const mapFrame = document.getElementById('3475-map-iframe');
    if (mapPage) mapPage.classList.remove('hidden');
    document.body.classList.add('map-page-active');

    // Fullscreen the actual cross-origin map frame from the menu tap.
    // The iframe already has allowfullscreen; this keeps the request within
    // the original user activation instead of waiting for iframe load.
    if (mapFrame && !document.fullscreenElement) {
        try {
            const request = mapFrame.requestFullscreen
                ? mapFrame.requestFullscreen({ navigationUI: 'hide' })
                : null;
            if (request && typeof request.catch === 'function') {
                request.catch(() => {
                    if (mapPage) mapPage.classList.add('map-fullscreen-fallback');
                });
            } else if (!request && mapPage) {
                mapPage.classList.add('map-fullscreen-fallback');
            }
        } catch (error) {
            if (mapPage) mapPage.classList.add('map-fullscreen-fallback');
        }
    }
    if (typeof init3475Map === 'function') init3475Map();
}

function close3475Map() {
    const mapPage = document.getElementById('3475-map-page');
    if (mapPage) mapPage.classList.remove('map-fullscreen-fallback');
    document.body.classList.remove('map-page-active');
    if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
    }
    showAllianceMenu();
}
