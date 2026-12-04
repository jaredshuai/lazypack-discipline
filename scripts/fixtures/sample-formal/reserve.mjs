// Toy counter: each accepted reservation consumes one unit within a fixed limit.
export function reserve(used, limit) {
  if (used >= limit) return used;
  return used + 1;
}
