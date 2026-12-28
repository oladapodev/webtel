// Sets the theme before first paint. A separate file, because the security policy blocks inline scripts.
(() => {
  try {
    const stored = localStorage.getItem('webtel-theme');
    const preference =
      stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system';
    const dark =
      preference === 'dark' ||
      (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('light', !dark);
  } catch {}
})();
