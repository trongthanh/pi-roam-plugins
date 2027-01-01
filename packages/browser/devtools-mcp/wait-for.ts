// Copyright 2025 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.
//
// From chrome-devtools-mcp 1.17.0 (c8b74b6), src/utils/WaitForHelper.ts. Changed for this plugin: dialogs are never answered here (the pane or the `answer` tool does), what the
// action did is not summed up, and a navigation has 10 s.

import type {CDPSession, Frame, Page, Protocol, WaitForOptions} from 'puppeteer-core';

/** Puppeteer's page with its own session, which it keeps to itself. */
type CdpPage = Omit<Page, 'mainFrame' | 'waitForNavigation'> & {
  _client(): CDPSession;
  mainFrame(): Frame & {_id: string};
  waitForNavigation(options: WaitForOptions & {ignoreSameDocumentNavigation: boolean}): Promise<unknown>;
};

export class WaitForHelper {
  #abortController = new AbortController();
  #page: CdpPage;
  #stableDomTimeout = 3000;
  #stableDomFor = 100;
  #expectNavigationIn = 100;
  #navigationTimeout = 10_000;

  /** Track all dialogs as they pause the renderer. */
  #dialogDetected = false;

  constructor(page: Page) {
    this.#page = page as unknown as CdpPage;
  }

  /**
   * A wrapper that executes a action and waits for
   * a potential navigation, after which it waits
   * for the DOM to be stable before returning.
   */
  async waitForStableDom(): Promise<void> {
    // Bound the setup evaluation against the stable-DOM timeout. Without this
    // cap a paused renderer (e.g. an open dialog) would make evaluateHandle
    // hang until protocolTimeout (default 180s) inside the context queue.
    using stableDomObserver = await Promise.race([
      this.#page.evaluateHandle(timeout => {
        let timeoutId: ReturnType<typeof setTimeout>;
        function callback(): void {
          clearTimeout(timeoutId);
          timeoutId = setTimeout(() => {
            domObserver.resolver.resolve();
            domObserver.observer.disconnect();
          }, timeout);
        }
        const domObserver = {
          resolver: Promise.withResolvers<void>(),
          observer: new MutationObserver(callback),
        };
        // It's possible that the DOM is not gonna change so we
        // need to start the timeout initially.
        callback();

        domObserver.observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
        });

        return domObserver;
      }, this.#stableDomFor),
      this.timeout(this.#stableDomTimeout) as Promise<undefined>,
    ]).catch(() => undefined);

    if (!stableDomObserver) {
      return;
    }

    this.#abortController.signal.addEventListener('abort', async () => {
      try {
        await stableDomObserver.evaluate(observer => {
          observer.observer.disconnect();
          observer.resolver.resolve();
        });
      } catch {
        // Ignored cleanup errors
      }
    });

    return await Promise.race([
      stableDomObserver.evaluate(async observer => {
        return await observer.resolver.promise;
      }),
      this.timeout(this.#stableDomTimeout).then(() => {
        throw new Error('Timeout');
      }),
    ]);
  }

  timeout(time: number): Promise<void> {
    if (this.#abortController.signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>(res => {
      const id = setTimeout(res, time);
      this.#abortController.signal.addEventListener('abort', () => {
        res();
        clearTimeout(id);
      });
    });
  }

  async waitForEventsAfterAction(
    action: (signal: AbortSignal) => Promise<unknown>,
  ): Promise<void> {
    if (this.#abortController.signal.aborted) {
      throw new Error("Can't re-use a WaitForHelper");
    }
    const dialogHandler = (): void => {
      this.#dialogDetected = true;
      this.#abortController.abort(new Error('Action interrupted by a dialog'));
    };
    this.#page.on('dialog', dialogHandler);
    this.#abortController.signal.addEventListener('abort', () => {
      this.#page.off('dialog', dialogHandler);
    });

    // A scoped AbortController used to clean up navigation probe listeners.
    // When aborted (either after navigation detection finishes or if this.#abortController
    // aborts), it removes CDP navigation probe listeners and automatically
    // detaches the abort listener from this.#abortController.signal.
    const navigationAbortController = new AbortController();
    const navigationStartedResolvers = Promise.withResolvers<boolean>();

    const navigationListener = (
      event: Protocol.Page.FrameStartedNavigatingEvent,
    ): void => {
      if (event.frameId !== this.#page.mainFrame()._id) {
        return;
      }
      if (
        event.navigationType === 'sameDocument' ||
        event.navigationType === 'historySameDocument'
      ) {
        return;
      }

      navigationStartedResolvers.resolve(true);
    };
    const requestedNavigationListener = (
      event: Protocol.Page.FrameRequestedNavigationEvent,
    ): void => {
      if (event.frameId === this.#page.mainFrame()._id) {
        navigationStartedResolvers.resolve(true);
      }
    };

    this.#page._client().on('Page.frameStartedNavigating', navigationListener);
    this.#page
      ._client()
      .on('Page.frameRequestedNavigation', requestedNavigationListener);
    navigationAbortController.signal.addEventListener('abort', () => {
      this.#page
        ._client()
        .off('Page.frameStartedNavigating', navigationListener);
      this.#page
        ._client()
        .off('Page.frameRequestedNavigation', requestedNavigationListener);
    });
    this.#abortController.signal.addEventListener(
      'abort',
      () => {
        navigationStartedResolvers.resolve(false);
        navigationAbortController.abort();
      },
      {signal: navigationAbortController.signal},
    );

    // Puppeteer's waitForNavigation must be started before the action runs so that
    // it captures the pre-action loader ID. If started after the action triggers navigation,
    // it risks recording the new loader ID and hanging until timeout.
    // If no navigation occurs, this.#abortController will cancel it in the finally block.
    const navigationFinished = this.#page
      .waitForNavigation({
        timeout: 0,
        signal: this.#abortController.signal,
        ignoreSameDocumentNavigation: true,
      })
      .then(result => {
        navigationStartedResolvers.resolve(true);
        return result;
      })
      .catch(error => {
        if (
          this.#abortController.signal.aborted ||
          (error instanceof Error && error.name === 'AbortError')
        ) {
          return;
        }
        throw error;
      });

    try {
      await action(this.#abortController.signal);
    } catch (error) {
      // Clear up pending promises
      this.#abortController.abort();
      throw error;
    }

    const navigationStarted = await Promise.race([
      navigationStartedResolvers.promise,
      this.timeout(this.#expectNavigationIn).then(() => {
        navigationStartedResolvers.resolve(false);
        return false;
      }),
    ]);
    navigationAbortController.abort();

    try {
      // Only await navigation if one was actually initiated; otherwise, the
      // pending waitForNavigation promise will be cancelled when this.#abortController aborts.
      if (navigationStarted) {
        await Promise.race([
          navigationFinished,
          this.timeout(this.#navigationTimeout),
        ]);
      }

      if (this.#dialogDetected) {
        return;
      }

      // Wait for stable dom after navigation so we execute in
      // the correct context
      await this.waitForStableDom();
    } catch {
      // The page moved on while it was watched.
    } finally {
      this.#abortController.abort();
    }
  }
}
