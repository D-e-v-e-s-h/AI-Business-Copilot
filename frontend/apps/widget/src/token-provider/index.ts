/**
 * The widget's authentication boundary, and the whole of it.
 *
 * The customer application authenticates its users and issues the JWT; this
 * directory does nothing but validate that a `tokenProvider` was supplied and
 * hand it to the shared API client, which calls it before each request.
 */

export { resolveWidgetConfig } from "./resolve-config";
