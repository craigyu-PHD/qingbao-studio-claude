import Studio from "./Studio.jsx";
import CloudLogin from "./CloudLogin.jsx";
import { cloud } from "./lib/host-bridge.mjs";
export default function App() {
  return cloud ? <CloudLogin>{({ identity, quota, refreshSession, onSessionExit, onAccountSettings }) => <Studio identity={identity} quota={quota} refreshSession={refreshSession} onSessionExit={onSessionExit} onAccountSettings={onAccountSettings} />}</CloudLogin> : <Studio />;
}
