// First, and on its own line: it takes the desktop window's key out of the address
// before the router (imported by App) reads it.
import "./lib/desktop.svelte";
import { mount } from "svelte";
import "./styles/base.css";
import "./styles/controls.css";
import App from "./App.svelte";

mount(App, { target: document.getElementById("app")! });
