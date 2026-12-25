// Runs as a worker, because browsers slow down the timers of pages in the background. A lead
// with another tab open should still see "Your turn!" in time.

setInterval(() => postMessage('tick'), 250);
