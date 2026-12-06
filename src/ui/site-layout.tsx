"use client";

import { Button } from "@ui-sdk/react/button";
import { TransitionLink } from "glimm/next";
import { MessageCircleIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { siteNotice } from "./site-notice.ts";
import { StoryChatPanel } from "./story-chat-panel.tsx";
import { STORIES_PATH } from "./story-page-url.ts";
import { ThemeSwitcher } from "./theme-switcher.tsx";

export function SiteLayout({ children }: { children: ReactNode }) {
  const [isChatOpen, setChatOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const closeChat = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true });
    setChatOpen(false);
  }, []);

  useEffect(() => {
    function openFromLink() {
      const { hash, pathname, search } = window.location;
      if (hash !== "#conversacion") return;
      window.history.replaceState(null, "", `${pathname}${search}`);
      setChatOpen(true);
    }

    openFromLink();
    window.addEventListener("hashchange", openFromLink);
    return () => window.removeEventListener("hashchange", openFromLink);
  }, []);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const header = headerRef.current;
    const notice = noticeRef.current;
    if (!isChatOpen || !panel || !header || !notice) return;

    const visibleTop = header.getBoundingClientRect().bottom;
    const panelTop = panel.getBoundingClientRect().top;
    if (panelTop < visibleTop) {
      window.scrollBy({ top: panelTop - visibleTop, behavior: "instant" });
    }
    panel.focus({ preventScroll: true });

    const fitChatToViewport = () => {
      panel.style.setProperty("--chat-top", `${header.getBoundingClientRect().bottom}px`);
    };

    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) closeChat();
    }

    fitChatToViewport();
    const layoutSize = new ResizeObserver(fitChatToViewport);
    layoutSize.observe(header);
    layoutSize.observe(notice);
    window.addEventListener("scroll", fitChatToViewport, { passive: true });
    panel.addEventListener("keydown", dismissOnEscape);
    return () => {
      layoutSize.disconnect();
      window.removeEventListener("scroll", fitChatToViewport);
      panel.removeEventListener("keydown", dismissOnEscape);
    };
  }, [isChatOpen, closeChat]);

  return (
    <div className="site-layout flex-1" data-chat-open={isChatOpen ? "" : undefined}>
      <div
        ref={noticeRef}
        className="site-notice border-b bg-muted px-2 py-1 text-center text-sm text-muted-foreground lg:h-(--site-notice-height) lg:py-0"
      >
        <div className="flex items-center gap-1 lg:h-full">
          <span aria-hidden="true" className="size-9 shrink-0" />
          <p className="min-w-0 flex-1">
            Sitio hecho por fans. No es oficial ni está asociado al podcast.
          </p>
          <button
            type="button"
            aria-label="Cerrar aviso"
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => siteNotice.set("dismissed")}
          >
            <XIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      <header
        ref={headerRef}
        className="sticky top-0 z-20 border-b bg-background lg:h-(--site-header-height)"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-8 lg:h-full lg:py-0">
          <nav aria-label="Principal" className="flex items-center gap-4">
            <TransitionLink
              href={STORIES_PATH}
              className="rounded-sm font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              Historias<span className="hidden sm:inline"> del podcast</span>
            </TransitionLink>
            <TransitionLink
              href="/mapa"
              className="rounded-sm text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              Mapa
            </TransitionLink>
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-2 sm:gap-3">
            <ThemeSwitcher />
            <Button
              ref={triggerRef}
              aria-expanded={isChatOpen}
              aria-controls="story-chat-panel"
              data-variant={isChatOpen ? undefined : "solid"}
              onClick={() => (isChatOpen ? closeChat() : setChatOpen(true))}
            >
              <MessageCircleIcon aria-hidden="true" className="size-4 shrink-0" />
              Chatbot
            </Button>
          </div>
        </div>
      </header>

      <div className="site-content">
        <div className="site-chat-slot" inert={!isChatOpen}>
          <div className="min-h-0">
            <StoryChatPanel ref={panelRef} onClose={closeChat} />
          </div>
        </div>
        <div className="site-outlet @container min-w-0">{children}</div>
      </div>
    </div>
  );
}
