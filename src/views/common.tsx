import { Show, type JSX } from "solid-js";
import { IBack } from "../ui/icons";
import { pop } from "../ui/nav";

export function Header(props: { title: string; back?: boolean; right?: JSX.Element; large?: boolean }) {
  return (
    <header class="header" classList={{ large: props.large }}>
      <div class="header-bar">
        <Show when={props.back} fallback={<span />}>
          <button class="icon-btn back" onClick={pop} aria-label="Back"><IBack size={26} /></button>
        </Show>
        <div class="header-title">{props.large ? "" : props.title}</div>
        <div class="header-right">{props.right}</div>
      </div>
      <Show when={props.large}><h1>{props.title}</h1></Show>
    </header>
  );
}
