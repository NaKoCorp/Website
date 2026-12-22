// sky.js: plays each scene the first time half of it is in view, plays it
// again every cycle while it stays in view and the page is visible, and adds
// its Pause button (design foundation §5.9). Load as a module after the
// fragments. Without it a figure with data-autoplay plays once and stays
// still, the others stay still, and there is no button. Under reduced motion
// it does nothing: nothing moves and there is no button.

/** One figure: its cycle, its repeat and its Pause / Play button. */
function sky(figure) {
  const cycle = Number(figure.dataset.cycle);
  const { pauseLabel, playLabel } = figure.dataset;
  let inView = false;
  let paused = false;
  // A play is due: now for a figure waiting to be seen, at the end of each cycle.
  let due = !figure.hasAttribute('data-autoplay');
  let timer;

  /** At the end of this cycle, play again as soon as the figure is seen. */
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      due = true;
      tryPlay();
    }, cycle);
  }

  /** Start a cycle from the beginning: the still for one style pass, then the motion. */
  function play() {
    figure.classList.remove('is-playing');
    void figure.offsetWidth; // apply the still, so that every animation starts again
    figure.classList.add('is-playing');
    due = false;
    schedule();
  }

  function tryPlay() {
    if (due && !paused && inView && document.visibilityState === 'visible') play();
  }

  // The script owns the state. A figure with data-autoplay is already playing:
  // the class takes over from the attribute in one step, so nothing restarts.
  if (!due) {
    figure.classList.add('is-playing');
    schedule();
  }
  figure.removeAttribute('data-autoplay');

  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting && entry.intersectionRatio >= 0.5;
    tryPlay();
  }, { threshold: 0.5 }).observe(figure);
  document.addEventListener('visibilitychange', tryPlay);

  // A real button named after the scene. Pause shows the still at once and
  // ends the repeat; Play starts the cycle from the beginning. Its text says
  // what a press does, so it carries no pressed state; it keeps the focus.
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sky-pause';
  button.textContent = pauseLabel;
  button.addEventListener('click', () => {
    paused = !paused;
    button.textContent = paused ? playLabel : pauseLabel;
    if (!paused) {
      play();
      return;
    }
    clearTimeout(timer);
    due = false;
    figure.classList.remove('is-playing');
  });
  figure.append(button);
}

if (matchMedia('(prefers-reduced-motion: no-preference)').matches) {
  for (const figure of document.querySelectorAll('.sky-figure[data-cycle]')) {
    if (Number(figure.dataset.cycle) > 0) sky(figure);
  }
}
