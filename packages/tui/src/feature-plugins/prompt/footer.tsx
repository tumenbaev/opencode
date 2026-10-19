import { Plugin } from "@opencode/plugin/tui"
import { createMemo, createSignal, Show } from "solid-js"
import { contextUsage, formatContextUsage } from "../../util/session"
import { useTerminalDimensions } from "../../util/terminal-dimensions"
import { TextAttributes } from "@opentui/core"
import { useInteractivity } from "../../context/interactivity"
import { createGoal, GoalStatus } from "./goal"
import { busyCounts, busyTab } from "../../routes/session/composer/tabs"
import { useConfig } from "../../config"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

type FooterProps = {
  context: Plugin.Context
  sessionID?: string
  mode: "normal" | "shell"
  showDetails: boolean
  hints?: boolean
}

export function PromptFooterStatus(props: FooterProps) {
  const [liveHovered, setLiveHovered] = createSignal(false)
  const counts = createMemo(() =>
    props.sessionID
      ? busyCounts({ data: props.context.data, sessionID: props.sessionID, location: props.context.location })
      : { scripts: 0, subagents: 0, shells: 0 },
  )
  const scripts = createMemo(() => label(counts().scripts, "script"))
  const subagents = createMemo(() => label(counts().subagents, "subagent"))
  const shells = createMemo(() => label(counts().shells, "shell"))
  const status = createMemo(() => {
    if (!props.sessionID) return []
    const session = props.context.data.session.get(props.sessionID)
    if (!session) return []
    const usage = contextUsage(
      props.context.data.session.message.list(props.sessionID),
      props.context.data.location.model.list(session.location),
      session.revert?.messageID,
    )
    const cost = props.context.data.session.cost(props.sessionID)
    return [
      usage ? formatContextUsage(usage.tokens, usage.percent) : undefined,
      cost > 0 ? money.format(cost) : undefined,
    ].filter((item): item is string => Boolean(item))
  })
  const live = createMemo(() => [scripts(), subagents(), shells()].filter((item): item is string => Boolean(item)))
  const goal = createGoal(props.context, () => props.sessionID)
  const shortcut = (id: string) => props.context.keymap.shortcuts(id)[0]
  const statusVisible = () => live().length > 0 || goal() || (props.showDetails && status().length > 0)

  return (
    <Show when={props.mode === "normal" && statusVisible()}>
      <box flexDirection="row" flexShrink={1} minWidth={0}>
        <Show when={props.showDetails && status().length > 0}>
          <text fg={props.context.theme.text.muted} wrapMode="none" truncate flexShrink={1}>
            {status().join(" · ")}
            <Show when={live().length > 0 || goal()}> · </Show>
          </text>
        </Show>
        <Show when={live().length > 0}>
          <box
            flexShrink={0}
            onMouseOver={() => setLiveHovered(true)}
            onMouseOut={() => setLiveHovered(false)}
            onMouseUp={() => props.context.keymap.dispatch("session.child.first", busyTab(counts()))}
          >
            <text fg={liveHovered() ? props.context.theme.text.base : props.context.theme.text.muted} wrapMode="none">
              <Show when={shortcut("session.child.first")}>
                {(value) => <span style={{ fg: props.context.theme.text.base }}>{value()} </span>}
              </Show>
              {live().join(" · ")}
            </text>
          </box>
        </Show>
        <Show when={props.sessionID && goal()}>
          <Show when={live().length > 0}>
            <text fg={props.context.theme.text.muted} wrapMode="none" flexShrink={0}>
              {" · "}
            </text>
          </Show>
          <GoalStatus context={props.context} sessionID={props.sessionID ?? ""} goal={goal} />
        </Show>
      </box>
    </Show>
  )
}

export function PromptFooter(props: FooterProps) {
  const dimensions = useTerminalDimensions()
  // Prompt hints read as disabled while the session does not own input, e.g. while a side panel is focused.
  const interactive = useInteractivity()
  const command = () => props.context.keymap.shortcuts("command.palette.show")[0]

  return (
    <Show
      when={props.mode === "normal"}
      fallback={
        <text fg={props.context.theme.text.base} flexShrink={0}>
          esc{" "}
          <span style={{ fg: props.context.theme.text.muted }}>
            {dimensions().width < 44 ? "shell" : "exit shell mode"}
          </span>
        </text>
      }
    >
      <Show when={props.hints !== false && props.showDetails && dimensions().width >= 44 && command()}>
        <text
          fg={interactive() ? props.context.theme.text.base : props.context.theme.text.action.primary.disabled}
          attributes={interactive() ? 0 : TextAttributes.DIM}
          wrapMode="none"
          flexShrink={0}
        >
          {command()} <span style={interactive() ? { fg: props.context.theme.text.muted } : {}}>commands</span>
        </text>
      </Show>
    </Show>
  )
}

export default Plugin.define({
  id: "opencode.prompt.footer",
  setup(context) {
    context.ui.slot({
      append: "prompt.footer.status",
      render: (props) => (
        <PromptFooterStatus
          context={context}
          sessionID={props.sessionID}
          mode={props.mode}
          showDetails={props.showDetails}
        />
      ),
    })
    context.ui.slot({
      append: "prompt.footer",
      render: (props) => {
        const config = useConfig().data
        return (
          <PromptFooter
            context={context}
            sessionID={props.sessionID}
            mode={props.mode}
            showDetails={props.showDetails}
            hints={config.prompt?.hints}
          />
        )
      },
    })
  },
})

function label(count: number, noun: string) {
  return count ? `${count} ${noun}${count === 1 ? "" : "s"}` : undefined
}
