// The chart and renderer sample the same local date and solar model.
export function skyControls(atmo, { setTimeMode, setWeatherMode, syncAtmoButtons, clearInput }) {
  const $ = id => document.getElementById(id);
  const panel = $('sky-panel'), slider = $('sky-time'), play = $('sky-play');
  const x = minute => minute * 280 / 1440;
  const y = minute => {
    const { elev } = atmo.sunAtMinute(minute);
    return 54 - (elev >= 0 ? 46 : 14) * elev / (Math.PI / 2);
  };
  let lastPlace, lastMidnight;
  function update() {
    if (!panel.matches(':popover-open') || !atmo.place) return;
    if (lastPlace !== atmo.place || lastMidnight !== atmo.midnight) {
      lastPlace = atmo.place;
      lastMidnight = atmo.midnight;
      const path = Array.from({ length: 97 }, (_, i) =>
        `${i ? 'L' : 'M'}${x(i * 15)} ${y(i * 15).toFixed(2)}`);
      $('sun-path').setAttribute('d', path.join(' '));
    }
    const m = Math.floor(atmo.minutes);
    const preset = atmo.timeMode !== 'custom' && atmo.timeMode !== 'live';
    $('sun-dot').setAttribute('cx', x(m));
    $('sun-dot').setAttribute('cy', y(m));
    $('sun-dot').style.display = preset ? 'none' : '';
    slider.value = String(m);
    slider.setAttribute('aria-valuetext', atmo.clockLabel);
    $('sky-clock').value = preset ? atmo.timeMode + ' lighting' : atmo.clockLabel;
    play.textContent = atmo.playDay ? 'Pause day' : 'Play day';
    play.setAttribute('aria-pressed', String(atmo.playDay));
    const time = atmo.playDay ? '12 minutes per second' : preset ? 'Drag to set local time' :
      atmo.live?.offset == null && atmo.place.offset == null ? 'Approximate local time' : 'Local time';
    const weather = atmo.weatherMode === 'live' && !atmo.live ? ' · Using clear skies until live weather connects' : '';
    $('sky-note').textContent = time + weather;
  }
  panel.addEventListener('toggle', () => {
    clearInput();
    update();
  });
  slider.addEventListener('input', () => {
    atmo.setClock(slider.valueAsNumber);
    syncAtmoButtons();
    update();
  });
  play.addEventListener('click', () => {
    atmo.setClock(atmo.minutes, !atmo.playDay);
    syncAtmoButtons();
    update();
  });
  for (const [group, set] of [['sky-presets', setTimeMode], ['sky-weather', setWeatherMode]]) {
    for (const button of $(group).querySelectorAll('button')) {
      button.addEventListener('click', () => { set(button.dataset.v); update(); });
    }
  }
  return update;
}
