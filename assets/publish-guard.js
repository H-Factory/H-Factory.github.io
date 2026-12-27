// Links to pages that are not on this website lose their target.
(() => {
  const pages = new Set(["bauen-motor.html", "bauen-wickelstation.html", "bauen-wickler.html", "build.html", "container.html", "cycloid.html", "datenschutz.html", "en/bauen-motor.html", "en/bauen-wickelstation.html", "en/bauen-wickler.html", "en/build.html", "en/container.html", "en/cycloid.html", "en/datenschutz.html", "en/index.html", "en/konstruktionen.html", "en/lernen.html", "en/metafabrik.html", "en/motor-erleben.html", "en/pitch.html", "en/produkte.html", "en/projekt.html", "en/roboter-p01.html", "en/roboter-p02.html", "en/roboter-p03.html", "en/roboter-p04.html", "en/roboter-p05.html", "en/robots.html", "en/standort.html", "en/tour.html", "en/twin-z2.html", "en/twin.html", "en/viewer.html", "en/vision.html", "en/zeitreise.html", "index.html", "konstruktionen.html", "lernen.html", "metafabrik.html", "motor-erleben.html", "pitch.html", "produkte.html", "projekt.html", "roboter-p01.html", "roboter-p02.html", "roboter-p03.html", "roboter-p04.html", "roboter-p05.html", "robots.html", "standort.html", "tour.html", "twin-z2.html", "twin.html", "viewer.html", "vision.html", "zeitreise.html"]);
  const actions = ["button", "chip", "entry", "ds-home-tile", "sim-link", "tour-doc"];
  const withheld = [".step", ".stl", ".3mf", ".gcode", ".urdf", ".zip", ".py", ".cfg", "bauen-wickler/gcode/fluidnc_v0.yaml", "bauen-motor/messprotokoll.vorlage.json", ".yaml", ".yml", ".py", ".cfg", ".ini", ".toml", ".ino", ".urdf", ".csv", ".sh", ".ipynb"];
  for (const id of ["site-link"]) {
    const element = document.getElementById(id);
    if (element) element.style.display = 'none';
  }
  const root = new URL('..', document.currentScript.src).pathname;
  const check = (link) => {
    const url = new URL(link.getAttribute('href'), location.href);
    let name = url.pathname.startsWith(root) ? url.pathname.slice(root.length) : url.pathname;
    if (name === '' || name.endsWith('/')) name += 'index.html';
    if (url.origin === location.origin && name.endsWith('.html') && !pages.has(name)) {
      if (actions.some((name) => link.classList.contains(name))) link.style.display = 'none';  // scripts may still address it
      else link.removeAttribute('href');
    }
    if (url.origin === location.origin && withheld.some((ending) => name.toLowerCase().endsWith(ending))) link.style.display = 'none';
  };
  const sweep = () => document.querySelectorAll('a[href]').forEach(check);
  new MutationObserver(sweep).observe(document.body, { subtree: true, childList: true, attributeFilter: ['href'] });
  sweep();
})();
