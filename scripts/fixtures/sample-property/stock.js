export class Stock {
  #units = 0;
  get units() { return this.#units; }
  add(n) { this.#units += n; }
  take(n) {
    if (n > this.#units) return false;
    this.#units -= n;
    return true;
  }
}
