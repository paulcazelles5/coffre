export const log = {
  info: (...a: unknown[]) => console.log(...a),
  error: (...a: unknown[]) => console.error(...a),
  warn: (...a: unknown[]) => console.warn(...a),
};
