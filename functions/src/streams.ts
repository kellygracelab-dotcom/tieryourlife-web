import { EventEmitter } from "node:events";

/**
 * Reading one file of over some 60 KB from the bucket puts 12 listeners on
 * one stream of the storage library's own (teeny-request, 8.4.0), however
 * large the file: two over what Node takes for a leak, and the log had 5670
 * such warnings a day (26.12.2026). A real leak grows, and is still told of.
 */
export const LISTENERS_ALLOWED = 20;

EventEmitter.defaultMaxListeners = LISTENERS_ALLOWED;
