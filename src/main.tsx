import { render } from "@solidjs/web";
import "./ui/styles/theme.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element #root not found");
}

render(() => <App />, root);
