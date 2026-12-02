/** Browser fetch does not reveal whether a network failure is CORS, offline or blocked. */
export function NetworkTroubleshooting({ kind, t }: { kind: "local" | "cloud"; t: (text: string) => string }) {
  const common = "The browser could not determine the cause. These checks cover common possibilities.";
  const steps = kind === "local" ? [
    "Confirm LM Studio is running and its server address and port match the settings.",
    "On a phone, localhost refers to the phone. Use the computer's reachable network address; both devices often need to be on the same network.",
    "Check the server's CORS settings, browser local-network permission, and the computer's firewall.",
    "An HTTPS page may be blocked from accessing an HTTP server. Check browser restrictions and use a supported secure connection when available.",
    "If the server is reachable by other devices, enable authentication and restrict access to trusted networks.",
  ] : [
    "Check your internet connection and whether the provider is available.",
    "Check whether the provider allows requests from this site's origin, including CORS preflight requests.",
    "Check browser extensions, VPN, firewall and network policies that may block the request.",
    "A browser network error does not confirm whether the provider received a request; retrying may incur charges.",
  ];
  return <div className="provider-network-help">
    <strong>{t("Network troubleshooting")}</strong>
    <p>{t(common)}</p>
    <ol>{steps.map((step) => <li key={step}>{t(step)}</li>)}</ol>
  </div>;
}
