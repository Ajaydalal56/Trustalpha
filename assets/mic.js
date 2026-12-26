/* Hands the microphone's samples to the page (see "Speak" in capital.html). Raw sound works the same in every browser; recorded files don't. */
registerProcessor("mic", class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
});
