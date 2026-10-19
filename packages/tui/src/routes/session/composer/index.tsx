import { createEffect, onCleanup, Show } from "solid-js"
import { useTheme } from "../../../context/theme"
import { SplitBorder } from "../../../ui/border"
import { Keymap } from "../../../context/keymap"
import { SubagentsTab } from "./subagents-tab"
import { ShellTab } from "./shell-tab"
import { ScriptsTab } from "./scripts-tab"
import { TerminalsTab } from "./terminals-tab"
import { ComposerContext } from "./context"
import { createComposerTabs } from "./tabs"

export type ComposerProps = {
  sessionID: string
  open: boolean
  defaultTab?: string
  onClose?: () => void
  terminals?: boolean
  visibleTerminalID?: string
}

export function Composer(props: ComposerProps) {
  const theme = useTheme()
  const tabs = createComposerTabs({ open: () => props.open, defaultTab: () => props.defaultTab })

  function close() {
    props.onClose?.()
  }

  const ctx = {
    register: tabs.register,
    active(id: string) {
      return props.open && tabs.active() === id
    },
    close,
  }

  const keymap = Keymap.use()
  createEffect(() => {
    if (!props.open) return
    const popMode = keymap.mode.push("composer")
    onCleanup(popMode)
  })

  const switchTab = (dir: number) => {
    const list = tabs.list()
    if (list.length <= 1) return
    const idx = list.findIndex((t) => t.id === tabs.active())
    tabs.setActive(list[(idx + dir + list.length) % list.length].id)
  }

  Keymap.createLayer(() => ({
    mode: "composer",
    enabled: () => props.open,
    priority: 1,
    commands: [
      { bind: "left", title: "Previous tab", group: "Composer", run: () => switchTab(-1) },
      { bind: "right", title: "Next tab", group: "Composer", run: () => switchTab(1) },
      { bind: "escape", title: "Close composer", group: "Composer", run: close },
      { bind: "ctrl+c", title: "Close composer", group: "Composer", run: close },
    ],
  }))

  return (
    <ComposerContext.Provider value={ctx}>
      <box flexShrink={0} visible={props.open}>
        <box
          {...SplitBorder}
          border={["left"]}
          borderColor={theme.border.base}
          backgroundColor={theme.background.raised.base}
          paddingLeft={1}
          paddingRight={2}
          paddingTop={1}
          paddingBottom={1}
        >
          <SubagentsTab sessionID={props.sessionID} />
          <ShellTab sessionID={props.sessionID} />
          <ScriptsTab sessionID={props.sessionID} />
          <Show when={props.terminals}>
            <TerminalsTab sessionID={props.sessionID} visibleTerminalID={props.visibleTerminalID} />
          </Show>
        </box>
      </box>
    </ComposerContext.Provider>
  )
}
