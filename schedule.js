// Shared schedule modal. Frostdragon uses the same UTC datetime format as Battlefield Open.
function isFrostdragonScheduleMode() {
    return typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
}

function canManageCurrentSchedule(legionName) {
    return isFrostdragonScheduleMode()
        ? (typeof canOpenPresidentPanel === 'function' && canOpenPresidentPanel())
        : canManageLegion(legionName);
}

function openScheduleModal(legionName) {
    if (!canManageCurrentSchedule(legionName)) {
        showToast("You don't have permission to set this legion's schedule.", "warning");
        return;
    }
    editingScheduleLegion = legionName;
    const frost = isFrostdragonScheduleMode();
    document.getElementById('schedule-modal-target').innerText = frost ? 'Battlefield Open' : legionName;
    document.getElementById('schedule-modal-title').innerText = frost ? 'Set Battlefield Open' : 'Set Match Schedule';
    const saveButton = document.querySelector('#schedule-modal .btn-apply');
    if (saveButton) saveButton.innerText = frost ? 'Save Battlefield Open' : 'Save Schedule';
    const dateInput = document.getElementById('input-match-datetime');
    const dayInput = document.getElementById('input-match-day');
    const timeInput = document.getElementById('input-match-time');
    if (frost) {
        const existing = typeof fdtSettings !== 'undefined' ? fdtSettings.open : null;
        dateInput.value = existing ? new Date(existing).toISOString().slice(0, 16) : '';
        dateInput.classList.remove('hidden');
        document.getElementById('schedule-datetime-group')?.classList.remove('hidden');
        dayInput?.closest('.form-group')?.classList.add('hidden');
        timeInput?.closest('.form-group')?.classList.add('hidden');
    } else {
        dateInput.classList.add('hidden');
        document.getElementById('schedule-datetime-group')?.classList.add('hidden');
        dayInput?.closest('.form-group')?.classList.remove('hidden');
        timeInput?.closest('.form-group')?.classList.remove('hidden');
        dayInput.value = "";
        timeInput.value = "";
    }
    document.getElementById('schedule-modal').classList.remove('hidden');
}

function closeScheduleModal() {
    document.getElementById('schedule-modal').classList.add('hidden');
}

async function submitMatchSchedule() {
    if (!editingScheduleLegion || !canManageCurrentSchedule(editingScheduleLegion)) return;
    const client = getSupabase();
    if (!client) return;

    const frost = isFrostdragonScheduleMode();
    let matchTime;
    let payload;
    if (frost) {
        const value = document.getElementById('input-match-datetime').value;
        if (!value) {
            showToast("Please select the Battlefield Open date and time.", "warning");
            return;
        }
        // datetime-local has no timezone. Treat the entered value as UTC, exactly like the roster control.
        const iso = new Date(value + 'Z').toISOString();
        matchTime = new Date(iso).toLocaleString('en-GB', {
            timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'short',
            year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
        }) + ' UTC';
        payload = { frostdragon_battlefield_open_utc: iso };
    } else {
        const matchDay = document.getElementById('input-match-day').value;
        const matchTimeOnly = document.getElementById('input-match-time').value;
        if (!matchDay) {
            showToast("Please select a match day!", "warning");
            return;
        }
        if (!matchTimeOnly) {
            showToast("Please select a match time!", "warning");
            return;
        }
        matchTime = `${matchDay}, ${matchTimeOnly}`;
        const fieldName = ({
            'Legion 1': 'legion1_schedule',
            'Legion 2': 'legion2_schedule',
            'Legion 1 - Alliance B': 'legion1b_schedule',
            'Legion 2 - Alliance B': 'legion2b_schedule'
        })[editingScheduleLegion] || 'legion1_schedule';
        payload = { [fieldName]: matchTime };
    }

    const confirmed = await showCustomConfirmAsync(
        frost ? `Set Battlefield Open to ${matchTime}?` : `Save ${editingScheduleLegion} match time as ${matchTime}?`,
        '#2563eb'
    );
    if (!confirmed) return;

    const submitBtn = document.querySelector('#schedule-modal .btn-apply');
    const originalLabel = submitBtn?.innerText || 'Save Schedule';
    if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = "Saving..."; }
    try {
        const { error } = await client.from('footer_settings').update(payload).eq('id', 'main');
        if (error) throw error;
        showToast(frost ? 'Battlefield Open schedule updated!' : `Schedule for ${editingScheduleLegion} updated!`, "success");
        closeScheduleModal();
        if (frost && typeof loadFdtSettings === 'function') await loadFdtSettings();
        await loadLegionSchedules();
    } catch (error) {
        showToast("Failed to save schedule: " + error.message, "error");
    } finally {
        if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = originalLabel; }
    }
}

async function loadLegionSchedules() {
    const client = getSupabase();
    if (!client) return;

    try {
        const { data } = await client.from('footer_settings').select('legion1_schedule, legion2_schedule, legion1b_schedule, legion2b_schedule, frostdragon_battlefield_open_utc').eq('id', 'main').single();
        if (data) {
            if (isFrostdragonScheduleMode()) {
                const value = data.frostdragon_battlefield_open_utc;
                const display = value ? new Date(value).toLocaleString('en-GB', {
                    timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'short',
                    year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
                }) + ' UTC' : '';
                ['display-schedule-legion-1','display-schedule-legion-2','display-schedule-legion-1b','display-schedule-legion-2b'].forEach(id => {
                    const el = document.getElementById(id);
                    if (!el) return;
                    const span = el.querySelector('.schedule-time-val');
                    if (span) span.innerText = display || '-';
                    el.style.display = value ? 'block' : 'none';
                });
                return;
            }
            const applySched = (id, value) => {
                const el = document.getElementById(id);
                if (!el) return;
                if (value) {
                    const span = el.querySelector('.schedule-time-val');
                    if (span) span.innerText = value;
                    el.style.display = 'block';
                } else {
                    el.style.display = 'none';
                }
            };
            applySched('display-schedule-legion-1', data.legion1_schedule);
            applySched('display-schedule-legion-2', data.legion2_schedule);
            applySched('display-schedule-legion-1b', data.legion1b_schedule);
            applySched('display-schedule-legion-2b', data.legion2b_schedule);
        }
    } catch (err) {}
}

