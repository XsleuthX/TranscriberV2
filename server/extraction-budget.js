/** Space reserved for in-flight uploads and their simultaneous decoded output. */
const budgets = new WeakMap();
export function extractionBudget(env) {
  if (!budgets.has(env)) {
    const configured = Number(env.MEDIA_TEMP_BUDGET_BYTES);
    const hosted = env.RENDER === 'true' || !!env.RENDER_SERVICE_ID;
    // Leave headroom below Render's observed 2 GB /tmp eviction threshold.
    const ceiling = hosted ? 1536 * 1024 ** 2 : Infinity;
    const limit = configured > 0 ? Math.min(configured, ceiling) : ceiling;
    let reserved = 0;
    budgets.set(env, () => {
      let held = 0;
      return {
        add(bytes) {
          if (held + bytes > limit) throw Object.assign(new Error('This file and its extracted audio exceed the temporary storage limit. Use a smaller proxy or audio-only file.'), {status:413});
          if (reserved + bytes > limit) throw Object.assign(new Error('Audio preparation is using the available temporary storage. Try again after other imports finish.'), {status:429});
          held += bytes;
          reserved += bytes;
        },
        release() { reserved -= held; held = 0; }
      };
    });
  }
  return budgets.get(env)();
}
