// STUDENT NAME, STUDENT NUMBER
// Bonus 13: a tiny client that plays one browser tab and prints what it receives.
// Run: deno run -A scripts/ws-client.ts <name> <token> [base url]
const [name = "tab", token = "", base = "ws://localhost:8000"] = Deno.args;
const socket = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
socket.onopen = () => console.log(`[${name}] connected`);
socket.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  const what = msg.task
    ? ` task ${msg.task.id} "${msg.task.title}" (${msg.task.status})`
    : "";
  console.log(`[${name}] ${msg.type}${what}`);
};
socket.onclose = (e) => console.log(`[${name}] closed (${e.code})`);
socket.onerror = () => console.log(`[${name}] error: could not connect`);
