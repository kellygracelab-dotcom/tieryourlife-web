import "./streams";
import { initializeApp } from "firebase-admin/app";
import { initializeFirestore } from "firebase-admin/firestore";

// Firestore over REST for single reads and writes: no gRPC channel to set
// up again after a quiet while. A list's page, the first answer a region's
// reader waits for, took 3 s after an idle quarter hour (Coordinator, 29.11).
// Not in the emulators: their Firestore takes gRPC without a token, and REST
// would ask Google for one.
const app = initializeApp();
if (process.env.FIRESTORE_EMULATOR_HOST === undefined)
  initializeFirestore(app, { preferRest: true });

export { onUserDeleted } from "./userDeleted";
export { web } from "./web";
