// ================= TEMA MERRY CHRISTMAS (otomatis 1–30 Desember, WIB) =================
// Dimuat tanpa "defer" di <head> supaya tema sudah terpasang sebelum halaman digambar.
// Uji tanpa menunggu tanggal: ?christmas=on atau ?christmas=off
(function () {
    'use strict';
    const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
    const root = document.documentElement;

    function isChristmasSeason(now = new Date()) {
        const preview = new URLSearchParams(location.search).get('christmas');
        if (preview === 'on') return true;
        if (preview === 'off') return false;
        const wib = new Date(now.getTime() + WIB_OFFSET_MS);
        return wib.getUTCMonth() === 11 && wib.getUTCDate() <= 30;
    }

    function apply() {
        const active = isChristmasSeason();
        root.classList.toggle('theme-christmas', active);
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', active ? '#5c0f17' : '#151821');
        return active;
    }

    window.isChristmasSeason = isChristmasSeason;
    let wasActive = apply();

    // Halaman yang dibiarkan terbuka ikut berganti saat tanggal berubah.
    function refresh() {
        const active = apply();
        if (active === wasActive) return;
        wasActive = active;
        if (!active && typeof stopSnowEffect === 'function') stopSnowEffect();
        if (active && typeof startSnowEffect === 'function' && typeof snowEnabled !== 'undefined' && snowEnabled) startSnowEffect();
    }
    setInterval(refresh, 60 * 1000);
    document.addEventListener('visibilitychange', refresh);
})();
