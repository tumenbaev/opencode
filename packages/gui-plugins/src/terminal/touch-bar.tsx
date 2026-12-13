import { createKeyed, Slot, usePlugin } from "@opencode/plugin/gui"
import { Button } from "@opencode/ui/button"
import { createMediaQuery } from "@solid-primitives/media"
import type { Terminal } from "ghostty-web"
import { createSignal, For, onCleanup, type JSX } from "solid-js"
import {
  modifiedInput,
  touchKey,
  touchModifier,
  touchRepeat,
  touchVisible,
  transitionTouch,
  type TouchEvent,
  type TouchKey,
  type TouchState,
} from "./touch-key"

const keys = ["Esc", "Tab", "ctrl", "alt", "Left", "Up", "Down", "Right"] as const

const arrows = { Left: "←", Up: "↑", Down: "↓", Right: "→" }

export function createTouchBar(opened: () => Terminal | undefined) {
  const plugin = usePlugin()
  const touch = plugin.desktop ? () => false : createMediaQuery("(hover: none) and (pointer: coarse)")
  const mobile = () => touch() && plugin.layout.narrow()
  const [state, setState] = createSignal<TouchState>({ type: "hidden" })
  const dispatch = (event: TouchEvent) => setState((current) => transitionTouch(current, event))
  const modifier = () => touchModifier(state())
  const blur = () => dispatch({ type: "blur" })
  const release = () => dispatch({ type: "release" })
  const consume = () => dispatch({ type: "consume" })

  const button = (term: Terminal, key: (typeof keys)[number]) => {
    const toggle = key === "ctrl" || key === "alt"
    const arrow = key !== "Esc" && key !== "Tab" && !toggle
    const label = () => plugin.t(`keys.${key}`)

    const send = (key: TouchKey, hold = false) => {
      const data = touchKey(key, modifier(), term.getMode(1))

      if (hold) dispatch({ type: "hold", data })
      else consume()
      term.input(data, true)
    }

    const press: JSX.EventHandler<HTMLButtonElement, PointerEvent> = (event) => {
      if (!arrow || !event.isPrimary || event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      send(key, true)
    }

    return (
      <Button
        variant="ghost-muted"
        class="h-9 min-w-0 rounded-lg px-0 text-[15px] leading-5"
        tabIndex={-1}
        aria-label={label()}
        aria-pressed={toggle ? modifier() === key : undefined}
        data-state={modifier() === key ? "pressed" : undefined}
        onPointerDown={press}
        onLostPointerCapture={release}
        onClick={(event: MouseEvent) => {
          if (toggle) return dispatch({ type: "toggle", modifier: key })

          // Pointer presses already sent the arrow; also support assistive clicks.
          if (!arrow || event.detail === 0) send(key)
        }}
      >
        {arrow ? <span class="text-[20px]">{arrows[key]}</span> : label()}
      </Button>
    )
  }

  // The shell's bottom slot stays below navigation even when the titlebar is at the bottom.
  createKeyed(
    () => touchVisible(state()) && mobile() && opened(),
    (term) => {
      onCleanup(blur)

      // Repeat the same chord until release, lost capture, or the bar going away.
      createKeyed(
        () => touchRepeat(state()),
        (data) => {
          const repeat = () => {
            timer = setTimeout(repeat, 70)
            term.input(data, true)
          }

          let timer = setTimeout(repeat, 400)
          onCleanup(() => clearTimeout(timer))
        },
      )

      plugin.add(Slot, {
        at: "window.bottom",
        render: () => (
          <div
            role="group"
            aria-label={plugin.t("keys.label")}
            dir="ltr"
            class="order-last grid grid-cols-8 h-10 shrink-0 items-center gap-1 px-2 bg-v2-background-bg-deep border-t border-v2-border-border-base touch-none select-none"
            onMouseDown={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <For each={keys}>{(key) => button(term, key)}</For>
          </div>
        ),
      })
    },
  )

  return {
    // Like the composer, wait for interaction rather than showing on programmatic autofocus.
    edit() {
      if (mobile() && opened()?.textarea === document.activeElement) dispatch({ type: "edit" })
    },
    blur,
    consume,
    input(data: string) {
      const held = modifier()

      if (!held) return data
      consume()

      return modifiedInput(data, held)
    },
  }
}
