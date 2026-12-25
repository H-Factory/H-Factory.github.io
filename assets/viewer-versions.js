// Version choice of the 3D viewer (viewer.html). Runs before model-stage.js, which loads the model named in the address and
// listens to #model-select: the entry of a robot there carries the address of the chosen version (p05, p05-v1.1.0,
// p05-konstruktion). p05 is always the newest one. A version without a model shows its picture instead of the canvas.
(() => {
  const models = document.getElementById('model-select');
  const bars = Array.from(document.querySelectorAll('[data-versions-of]'));
  const canvas = document.getElementById('viewer-canvas');
  const status = document.getElementById('stage-status');
  const unknown = document.getElementById('version-unknown');
  if (!models || !unknown) return;
  const robots = bars.map((bar) => ({bar, newest: bar.dataset.versionsOf, select: bar.querySelector('select'),
    option: Array.from(models.options).find((option) => option.value === bar.dataset.versionsOf)}));
  // Version and date stand in the choice below; in the closed list of assemblies a phone would cut them off.
  for (const robot of robots) robot.option.text = robot.option.text.replace(/, v\d.*$/, '');
  let wanted = null;        // address to show
  let ready = false;        // model-stage.js has read the address
  let own = false;

  function address(id) {
    const url = new URL(location.href);
    url.searchParams.set('model', id);
    history.replaceState(null, '', url);
  }

  function pictures(id) {   // null: the canvas
    const images = Array.from(canvas.parentElement.querySelectorAll('[data-state]'));
    for (const image of images) image.hidden = image.dataset.state !== id;
    canvas.hidden = !!id;
    status.hidden = !!id || !status.textContent;
    canvas.parentElement.hidden = !!id && images.every((image) => image.hidden);
    for (const part of document.querySelectorAll('.viewer-main .tools, .inspector')) part.hidden = !!id;
  }

  function choose(robot, id) {
    robot.select.value = id;
    const missing = 'missing' in robot.select.selectedOptions[0].dataset;
    for (const other of robots) other.bar.hidden = other !== robot;
    for (const note of robot.bar.querySelectorAll('[data-state]')) note.hidden = note.dataset.state !== id;
    pictures(missing ? id : null);
    robot.option.value = missing ? robot.newest : id;
    models.value = robot.option.value;
    wanted = id;
    address(ready ? id : robot.option.value);
    return !missing;
  }

  for (const robot of robots) {
    robot.select.addEventListener('change', () => {
      unknown.hidden = true;
      // always load: the stage may still be busy with another version, whatever it shows at the moment
      if (!choose(robot, robot.select.value)) return;
      own = true;
      models.dispatchEvent(new Event('change'));
      own = false;
    });
  }
  models.addEventListener('change', () => {
    if (own) return;
    unknown.hidden = true;
    const robot = robots.find((one) => one.option.selected);
    if (robot) choose(robot, robot.newest);
    else {
      for (const other of robots) other.bar.hidden = true;
      pictures(null);
      wanted = models.value;
      address(wanted);
    }
  }, {capture: true});
  // The first message of the stage comes after it has read the address. Messages about the model do not belong on a picture.
  new MutationObserver(() => {
    if (!ready && wanted) address(wanted);
    ready = true;
    status.hidden = canvas.hidden || !status.textContent;
  }).observe(status, {childList: true});

  const asked = new URLSearchParams(location.search).get('model') || models.value;
  const robot = robots.find((one) => asked === one.newest || asked.startsWith(one.newest + '-'));
  if (!robot) {             // the list of versions of this robot could not be read: its newest design, and the note says so
    const name = asked.split('-v')[0];
    if (name === asked || !Array.from(models.options).some((option) => option.value === name)) return;
    unknown.hidden = false;
    wanted = name;
    address(name);
    return;
  }
  const options = Array.from(robot.select.options);
  const found = options.find((option) => option.value === asked)      // the version of the newest entry has two addresses
    || options.find((option) => option.dataset.version && `${robot.newest}-${option.dataset.version}` === asked);
  unknown.hidden = !!found;
  choose(robot, found ? found.value : robot.newest);
})();
