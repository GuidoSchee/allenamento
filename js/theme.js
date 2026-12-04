(() => {
  const key = 'flexrep-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const choices = ['auto', 'light', 'dark'];
  let choice = 'auto';
  try {
    const saved = localStorage.getItem(key);
    if (choices.includes(saved)) choice = saved;
  } catch { /* The system setting is still available. */ }

  function apply() {
    const resolved = choice === 'auto' ? (system.matches ? 'dark' : 'light') : choice;
    document.documentElement.dataset.theme = resolved;
    document.querySelector('meta[name="theme-color"]').content = resolved === 'dark' ? '#101619' : '#f5f8f6';
  }
  function select(value) {
    choice = choices.includes(value) ? value : 'auto';
    apply();
    try { localStorage.setItem(key, choice); } catch { /* Keep the choice for this tab. */ }
  }
  apply();
  if (system.addEventListener) system.addEventListener('change', apply);
  else system.addListener(apply);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    choice = choices.includes(event.newValue) ? event.newValue : 'auto';
    apply();
    const field = document.getElementById('theme');
    if (field) field.value = choice;
  });
  window.flexrepTheme = { get choice() { return choice; }, select };
})();
