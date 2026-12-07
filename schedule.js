function isFrostdragonScheduleMode() {
    return typeof getBattleTheme === 'function' && getBattleTheme() === 'frostdragon';
}

function openScheduleModal(legionName) {
    if (isFrostdragonScheduleMode()) {
        if (typeof canOpenPresidentPanel !== 'function' || !canOpenPresidentPanel()) {
            showToast("Full-access staff only.", "warning");
            return;
        }
        editingScheduleLegion = legionName;
        document.getElementById('schedule-modal-target').innerText = 'Battlefield Open';
        document.getElementById('schedule-modal-title').innerText = 'Set Battlefield Open';
        document.getElementById('schedule-match-fields').classList.add('hidden');
        document.getElementById('schedule-datetime-group').classList.remove('hidden');
        document.getElementById('input-match-datetime').value = '';
        document.getElementById('schedule-modal').classList.remove('hidden');
        loadFdtHomepageSchedule();
        return;
    }

    if (!canManageLegion(legionName)) {
        showToast("You don't have permission to set this legion's schedule.", "warning");
        return;
    }
    editingScheduleLegion = legionName;
    document.getElementById('schedule-modal-target').innerText = legionName;
    document.getElementById('schedule-modal-title').innerText = 'Set Match Schedule';
    document.getElementById('schedule-match-fields').classList.remove('hidden');
    document.getElementById('schedule-datetime-group').classList.add('hidden');
    document.getElementById('input-match-time').value = "";
    document.getElementById('input-match-day').value = "";
    document.getElementById('schedule-modal').classList.remove('hidden');
}

function closeScheduleModal() {
    document.getElementById('schedule-modal').classList.add('hidden');
}

async function loadFdtHomepageSchedule() {
    const client = getSupabase();
    if (!client) return;
    const input = document.getElementById('input-match-datetime');
    if (!input) return;

    const { data, error } = await client.from('footer_settings')
        .select('frostdragon_battlefield_open_utc')
        .eq('id', 'main')
        .single();

    if (error) {
        showToast('Unable to load Battlefield Open: ' + error.message, 'error');
        return;
    }
    // The roster treats datetime-local values as UTC; keep exactly the same convention.
    const saved = data?.frostdragon_battlefield_open_utc;
    input.value = saved ? new Date(saved).toISOString().slice(0, 16) : '';
}

async function submitMatchSchedule() {
    if (!editingScheduleLegion) return;
    const client = getSupabase();
    if (!client) return;

    if (isFrostdragonScheduleMode()) {
        if (typeof canOpenPresidentPanel !== 'function' || !canOpenPresidentPanel()) {
            showToast('Full-access staff only.', 'warning');
            return;
        }
        const value = document.getElementById('input-match-datetime').value;
        if (!value) {
            showToast('Please select the Battlefield Open date and time.', 'warning');
            return;
        }
        const utcValue = new Date(value + 'Z');
        if (Number.isNaN(utcValue.getTime())) {
            showToast('Invalid Battlefield Open date and time.', 'warning');
            return;
        }
        const confirmed = await showCustomConfirmAsync(
            'Save Battlefield Open as ' + value.replace('T', ' ') + ' UTC?',
            '#2563eb'
        );
        if (!confirmed) return;

        const submitBtn = document.querySelector('#schedule-modal .btn-apply');
        if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = 'Saving...'; }
        const { error } = await client.from('footer_settings').update({
            frostdragon_battlefield_open_utc: utcValue.toISOString()
        }).eq('id', 'main');
        if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = 'Save Schedule'; }

        if (error) {
            showToast('Failed to save Battlefield Open: ' + error.message, 'error');
            return;
        }
        showToast('Battlefield Open updated!', 'success');
        closeScheduleModal();
        if (typeof loadFdtSettings === 'function') await loadFdtSettings();
        await loadLegionSchedules();
        return;
    }

    if (!canManageLegion(editingScheduleLegion)) return;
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
    const matchTime = `${matchDay}, ${matchTimeOnly}`;
    const fieldName = ({
        'Legion 1': 'legion1_schedule',
        'Legion 2': 'legion2_schedule',
        'Legion 1 - Alliance B': 'legion1b_schedule',
        'Legion 2 - Alliance B': 'legion2b_schedule'
    })[editingScheduleLegion] || 'legion1_schedule';

    const confirmed = await showCustomConfirmAsync(
        `Save ${editingScheduleLegion} match time as ${matchTime}?`,
        '#2563eb'
    );
    if (!confirmed) return;

    const submitBtn = document.querySelector('#schedule-modal .btn-apply');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.innerText = "Saving..."; }
    const { error } = await client.from('footer_settings').update({
        [fieldName]: matchTime
    }).eq('id', 'main');
    if (submitBtn) { submitBtn.disabled = false; submitBtn.innerText = "Save Schedule"; }

    if (!error) {
        showToast(`Schedule for ${editingScheduleLegion} updated!`, "success");
        closeScheduleModal();
        loadLegionSchedules();
    } else {
        showToast("Failed to save schedule: " + error.message, "error");
    }
}

async function loadLegionSchedules() {
    const client = getSupabase();
    if (!client) return;

    try {
        const frostdragon = isFrostdragonScheduleMode();
        const columns = frostdragon
            ? 'frostdragon_battlefield_open_utc'
            : 'legion1_schedule, legion2_schedule, legion1b_schedule, legion2b_schedule';
        const { data, error } = await client.from('footer_settings')
            .select(columns).eq('id', 'main').single();
        if (error || !data) return;

        const applySched = (id, value, label) => {
            const el = document.getElementById(id);
            if (!el) return;
            const span = el.querySelector('.schedule-time-val');
            const caption = el.querySelector('.schedule-label');
            if (caption) caption.textContent = label ? label + ':' : 'Match Time:';
            if (value) {
                if (span) span.innerText = value;
                el.style.display = 'block';
            } else {
                el.style.display = 'none';
            }
        };

        if (frostdragon) {
            const value = data.frostdragon_battlefield_open_utc
                ? new Date(data.frostdragon_battlefield_open_utc).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
                : '';
            applySched('display-schedule-legion-1', value, 'Battlefield Open');
            applySched('display-schedule-legion-2', value, 'Battlefield Open');
            applySched('display-schedule-legion-1b', value, 'Battlefield Open');
            applySched('display-schedule-legion-2b', value, 'Battlefield Open');
        } else {
            applySched('display-schedule-legion-1', data.legion1_schedule);
            applySched('display-schedule-legion-2', data.legion2_schedule);
            applySched('display-schedule-legion-1b', data.legion1b_schedule);
            applySched('display-schedule-legion-2b', data.legion2b_schedule);
        }
    } catch (err) {
        console.warn('Unable to load legion schedules:', err);
    }
}
