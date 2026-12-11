// When the grid's filter row reaches the URL: typing is sent after a pause, and a URL change the
// grid did not send wins over typing still waiting. Kept apart from React, so it is unit-tested.

export type PendingSend = {
  /** A filter was typed: `send` runs after the pause, unless typing goes on. */
  typed(send: () => void): void;
  /** The grid asks for this URL now; typing still waiting is part of it. */
  sent(href: string): void;
  /**
   * The page's URL is now `href`. True when the filter row should follow it: always, unless the
   * grid's own last send came back while newer typing waits. Another URL drops that typing.
   */
  urlChanged(href: string): boolean;
  /** Whether `href` is the URL the grid last asked for, which no other URL has replaced since. */
  isOwn(href: string): boolean;
  dispose(): void;
};

export function createPendingSend(delayMs: number): PendingSend {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The URL the grid last asked for. Next discards a navigation a newer one supersedes, so only
  // the latest send can come back.
  let sentHref: string | null = null;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    typed(send) {
      cancel();
      timer = setTimeout(() => {
        timer = undefined;
        send();
      }, delayMs);
    },
    sent(href) {
      cancel();
      sentHref = href;
    },
    urlChanged(href) {
      if (href !== sentHref) {
        cancel();
        sentHref = null;
        return true;
      }
      return timer === undefined;
    },
    isOwn(href) {
      return href === sentHref;
    },
    dispose: cancel,
  };
}
