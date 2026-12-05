"use client";

import { Button } from "@ui-sdk/react/button";
import { TransitionLink } from "glimm/next";
import { MessageCircleIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { StoryChatPanel } from "./story-chat-panel.tsx";
import { ThemeSwitcher } from "./theme-switcher.tsx";

export function SiteLayout({ children }: { children: ReactNode }) {
  const [isChatOpen, setChatOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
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
    if (!isChatOpen || !panel || !header) return;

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
    const headerSize = new ResizeObserver(fitChatToViewport);
    headerSize.observe(header);
    window.addEventListener("scroll", fitChatToViewport, { passive: true });
    panel.addEventListener("keydown", dismissOnEscape);
    return () => {
      headerSize.disconnect();
      window.removeEventListener("scroll", fitChatToViewport);
      panel.removeEventListener("keydown", dismissOnEscape);
    };
  }, [isChatOpen, closeChat]);

  return (
    <div className="site-layout flex-1" data-chat-open={isChatOpen ? "" : undefined}>
      <div className="border-b bg-muted px-6 py-2.5 text-center text-sm text-muted-foreground lg:grid lg:h-(--site-notice-height) lg:place-items-center lg:py-0">
        Sitio hecho por fans. No es oficial ni está asociado al podcast.
      </div>
      <header
        ref={headerRef}
        className="sticky top-0 z-20 border-b bg-background lg:h-(--site-header-height)"
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-8 lg:h-full lg:py-0">
          <TransitionLink
            href="/"
            className="rounded-sm font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            Historias<span className="hidden sm:inline"> del podcast</span>
          </TransitionLink>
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
