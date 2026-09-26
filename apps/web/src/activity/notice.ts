/** Uma única mensagem transitória; substituir ou limpar cancela a expiração anterior. */
export class TransientNotice {
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly update: (message: string | null) => void) {}
  show(message: string, ms = 6000): void {
    clearTimeout(this.timer);
    this.update(message);
    this.timer = setTimeout(() => this.clear(), ms);
  }
  clear(): void { clearTimeout(this.timer); this.timer = undefined; this.update(null); }
}
