import { createRoot } from "react-dom/client";
import { PlayerApp } from "./PlayerApp";
import "../styles.css";

// The program (launcher/main.go) stays on for as long as its page is open.
new EventSource("alive");
// A file dropped beside the picture must not take the page away.
for (const t of ["dragover", "drop"]) window.addEventListener(t, (e) => e.preventDefault());

createRoot(document.getElementById("root")!).render(<PlayerApp />);
