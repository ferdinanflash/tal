// ================= ROSTER CHART: MULTI FLOATING WINDOW (desktop) =================
// Di desktop (layar lebar + mouse) tab Chart dan Image dipecah menjadi dua jendela yang bisa digeser,
// diubah ukurannya, dan dipakai bersamaan (termasuk saat Live Edit). Di HP/tablet tetap modal bertab.
// Isi jendela adalah elemen asli (#fdt-chart-view dan #fdt-chart-image-wrap) yang dipindahkan,
// jadi seluruh logika render di frostdragon.js dipakai apa adanya.
const FdtWindows = (function () {
    'use strict';
    const media = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');
    const NAMES = ['chart', 'image'];
    const TITLES = { chart: '📊 Chart', image: '🖼 Image' };
    const zoom = { chart: 1, image: 1 };
    const wins = {};
    let active = 'chart';
    let topZ = 1;
    let built = false;

    const $ = id => document.getElementById(id);
    const modal = () => $('fdt-chart-modal');
    const isFloating = () => !!modal()?.classList.contains('fdt-floating');
    const isVisible = name => isFloating() && !wins[name].classList.contains('hidden');

    function front(name) {
        active = name;
        wins[name].style.zIndex = ++topZ;
    }

    // Status jendela: '' (biasa), 'min' (hanya judul, di bawah layar), 'max' (selayar penuh).
    // Posisi dan ukuran asli tetap tersimpan di style elemen, jadi Restore kembali persis seperti semula.
    const stateOf = name => wins[name].classList.contains('fdt-win--min') ? 'min'
        : wins[name].classList.contains('fdt-win--max') ? 'max' : '';

    function setState(name, state) {
        const win = wins[name];
        win.classList.toggle('fdt-win--min', state === 'min');
        win.classList.toggle('fdt-win--max', state === 'max');
        [['.fdt-win-min', 'min', '−', 'Minimize'], ['.fdt-win-max', 'max', '□', 'Maximize']].forEach(([sel, key, icon, label]) => {
            const btn = win.querySelector(sel), on = state === key;
            btn.textContent = on ? '❐' : icon;
            btn.title = on ? 'Restore' : label;
            btn.setAttribute('aria-label', btn.title);
        });
        if (state === 'min') { if (name === 'image') closeFdtImageEditor(); }
        else front(name);
    }

    const toggleState = (name, state) => setState(name, stateOf(name) === state ? '' : state);

    // Jaga judul jendela tetap bisa dijangkau.
    function place(win, left, top) {
        win.style.left = Math.max(80 - win.offsetWidth, Math.min(left, window.innerWidth - 80)) + 'px';
        win.style.top = Math.max(0, Math.min(top, window.innerHeight - 44)) + 'px';
    }

    function layout() {
        const gap = 12, w = Math.floor((window.innerWidth - gap * 3) / 2), h = window.innerHeight - 90;
        NAMES.forEach((name, i) => {
            Object.assign(wins[name].style, {
                left: (gap + i * (w + gap)) + 'px', top: '70px', width: w + 'px', height: h - gap + 'px'
            });
        });
    }

    function makeDraggable(name) {
        const win = wins[name], bar = win.querySelector('.fdt-win-bar');
        bar.addEventListener('pointerdown', e => {
            if (e.button !== 0 || e.target.closest('button') || stateOf(name)) return;
            const dx = e.clientX - win.offsetLeft, dy = e.clientY - win.offsetTop;
            bar.setPointerCapture(e.pointerId);
            const move = ev => place(win, ev.clientX - dx, ev.clientY - dy);
            const stop = () => {
                bar.removeEventListener('pointermove', move);
                bar.removeEventListener('pointerup', stop);
                bar.removeEventListener('pointercancel', stop);
            };
            bar.addEventListener('pointermove', move);
            bar.addEventListener('pointerup', stop);
            bar.addEventListener('pointercancel', stop);
            e.preventDefault();
        });
        win.addEventListener('pointerdown', () => front(name), true);
        // Klik ganda judul: maximize / restore.
        bar.addEventListener('dblclick', e => {
            if (!e.target.closest('button')) setState(name, stateOf(name) ? '' : 'max');
        });
    }

    function build() {
        if (built) return;
        built = true;
        NAMES.forEach(name => {
            const other = name === 'chart' ? 'image' : 'chart';
            const win = document.createElement('section');
            win.className = 'fdt-win fdt-win--' + name;
            win.setAttribute('aria-label', 'Roster ' + name);
            win.innerHTML = `
              <header class="fdt-win-bar">
                <strong>${TITLES[name]}</strong>
                <div class="fdt-win-tools">
                  <span class="fdt-win-edit-slot"></span>
                  <button type="button" class="fdt-chart-tab fdt-win-reopen" data-win="${other}">${TITLES[other]}</button>
                  <div class="fdt-zoom-controls" role="group" aria-label="Zoom">
                    <button type="button" class="fdt-zoom-btn" data-zoom="-1" aria-label="Zoom out">−</button>
                    <button type="button" class="fdt-zoom-level" data-zoom="0" aria-label="Reset zoom to 100%">100%</button>
                    <button type="button" class="fdt-zoom-btn" data-zoom="1" aria-label="Zoom in">+</button>
                  </div>
                  <button type="button" class="fdt-win-btn fdt-win-min" title="Minimize" aria-label="Minimize">−</button>
                  <button type="button" class="fdt-win-btn fdt-win-max" title="Maximize" aria-label="Maximize">□</button>
                  <button type="button" class="fdt-win-close" aria-label="Close">&times;</button>
                </div>
              </header>
              <div class="fdt-guide-body fdt-win-body"></div>`;
            if (name === 'image') {
                win.insertAdjacentHTML('beforeend', `<footer class="fdt-win-foot">
                  <button type="button" class="btn-apply" onclick="shareFdtChartLink()">🔗 Share link</button>
                  <button type="button" class="btn-apply" onclick="downloadFdtChartImage()">⬇ Download PNG</button>
                </footer>`);
                win.querySelector('.fdt-win-edit-slot').innerHTML =
                    '<button type="button" class="fdt-chart-tab fdt-chart-edit-btn fdt-win-edit hidden" aria-pressed="false" onclick="toggleFdtChartEdit()">✏️ Live Edit</button>';
            }
            win.querySelector('.fdt-win-min').addEventListener('click', () => toggleState(name, 'min'));
            win.querySelector('.fdt-win-max').addEventListener('click', () => toggleState(name, 'max'));
            win.querySelector('.fdt-win-close').addEventListener('click', () => show(name, false));
            win.querySelector('.fdt-win-reopen').addEventListener('click', () => show(other, true));
            win.querySelectorAll('[data-zoom]').forEach(b => b.addEventListener('click', () => {
                const dir = Number(b.dataset.zoom);
                setZoom(name, dir ? zoom[name] + dir * FDT_ZOOM_STEP : 1);
            }));
            wins[name] = win;
            modal().appendChild(win);
            makeDraggable(name);
        });
    }

    function applyZoom() {
        const view = $('fdt-chart-view'), img = $('fdt-chart-image');
        if (view) view.style.zoom = zoom.chart === 1 ? '' : String(zoom.chart);
        if (img) { img.style.maxWidth = 'none'; img.style.width = (zoom.image * 100) + '%'; }
        NAMES.forEach(name => {
            wins[name].querySelector('.fdt-zoom-level').textContent = Math.round(zoom[name] * 100) + '%';
        });
    }

    function setZoom(name, value) {
        zoom[name] = Math.min(FDT_ZOOM_MAX, Math.max(FDT_ZOOM_MIN, Math.round(value * 100) / 100));
        applyZoom();
    }

    function show(name, visible) {
        wins[name].classList.toggle('hidden', !visible);
        if (visible) {
            setState(name, '');
            if (name === 'image') showFdtChartImage();
        } else if (NAMES.every(n => wins[n].classList.contains('hidden'))) {
            toggleFdtChartView(false);
            return;
        } else if (name === 'image') {
            closeFdtImageEditor();
        }
        syncReopen();
        syncFdtChartEditUi();
    }

    function syncReopen() {
        NAMES.forEach(name => {
            const btn = wins[name].querySelector('.fdt-win-reopen');
            btn.classList.toggle('hidden', !wins[btn.dataset.win].classList.contains('hidden'));
        });
    }

    // Pindahkan isi ke jendela (desktop) atau kembalikan ke modal bertab (HP).
    function mount(floating) {
        const box = modal(), view = $('fdt-chart-view'), img = $('fdt-chart-image-wrap'), edit = $('fdt-chart-edit-btn');
        if (!box || !view || !img || !edit || floating === isFloating()) return;
        if (floating) {
            build();
            box.classList.add('fdt-floating');
            box.removeAttribute('aria-modal');
            wins.chart.querySelector('.fdt-win-body').appendChild(view);
            wins.image.querySelector('.fdt-win-body').appendChild(img);
            wins.chart.querySelector('.fdt-win-edit-slot').appendChild(edit);
            view.classList.remove('hidden');
            img.classList.remove('hidden');
        } else {
            box.classList.remove('fdt-floating');
            box.setAttribute('aria-modal', 'true');
            const body = box.querySelector('.fdt-chart-modal-content .fdt-guide-body');
            body.append(view, img);
            box.querySelector('.fdt-chart-tabs').insertBefore(edit, box.querySelector('.fdt-chart-tabs .fdt-zoom-controls'));
        }
    }

    // Dipanggil setiap kali chart dibuka.
    function open() {
        mount(media.matches);
        if (!isFloating()) return;
        zoom.chart = zoom.image = 1;
        NAMES.forEach(name => { wins[name].classList.remove('hidden'); setState(name, ''); });
        layout();
        front('image');
        front('chart');
        syncReopen();
        applyZoom();
    }

    media.addEventListener('change', () => {
        if (!isFdtChartOpen()) return;
        closeFdtImageEditor();
        if (media.matches) open(); else mount(false);
        document.body.classList.toggle('fdt-guide-open', !isFloating());
        applyFdtZoom();
        applyFdtChartMode();
    });

    // Ctrl/⌘ + scroll memperbesar jendela di bawah kursor.
    function windowAt(target) {
        return NAMES.find(name => wins[name] && wins[name].contains(target));
    }

    return {
        open, isFloating, isVisible, applyZoom, windowAt,
        zoomBy: (dir, name = active) => setZoom(name, zoom[name] + dir * FDT_ZOOM_STEP),
        zoomReset: (name = active) => setZoom(name, 1)
    };
})();
