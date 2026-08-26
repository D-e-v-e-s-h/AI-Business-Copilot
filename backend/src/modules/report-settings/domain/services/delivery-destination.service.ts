import type { ReportDeliveryChannel } from "../entities/report-settings.entity.js";

/**
 * E.164: a leading "+", a non-zero country code digit, then 7–15 digits in
 * total. Architecture_Design.excalidraw's `report_settings` note is explicit —
 * "For WHATSAPP, this stores a single E.164 phone number" — so exactly one
 * number is accepted, with no separators, spaces or local formats to normalise.
 *
 * A stricter-than-necessary format is the right default here: an unreachable
 * number is discovered once a day at report time by a delivery failure, whereas
 * a rejected `POST`/`PATCH` is discovered immediately by the person typing it.
 */
export const E164_PHONE_NUMBER_PATTERN = /^\+[1-9]\d{6,14}$/;

export const isE164PhoneNumber = (value: string): boolean => E164_PHONE_NUMBER_PATTERN.test(value);

/**
 * The channels whose `deliveryDestination` is an E.164 phone number. Only
 * WHATSAPP exists; the Excalidraw's own note says the collection "supports
 * future delivery channels", and a future channel may well store something that
 * is not a phone number, so the rule is written per channel rather than as
 * "the destination is always a phone number".
 */
const PHONE_NUMBER_CHANNELS: readonly ReportDeliveryChannel[] = ["WHATSAPP"];

/**
 * Whether a destination that *is* present is well formed. Split from the
 * requiredness rule below because the two are checkable in different places: a
 * format is a property of the value alone, so a PATCH body can be rejected for
 * it immediately, whereas whether the field is required at all depends on the
 * channel the document will end up with.
 *
 * Returns field-level errors in the same `{ "<field>": "<message>" }` shape
 * `validateRequest` produces, so every path surfaces an identical
 * VALIDATION_ERROR response.
 */
export const findDeliveryDestinationFormatErrors = (
  deliveryDestination: string | undefined
): Record<string, string> => {
  if (deliveryDestination === undefined || isE164PhoneNumber(deliveryDestination)) {
    return {};
  }

  return {
    deliveryDestination: "deliveryDestination must be a single E.164 phone number (e.g. +919876543210)"
  };
};

/**
 * Architecture_Design.excalidraw: "deliveryDestination is required when
 * deliveryChannel = WHATSAPP."
 *
 * Applied to a *complete* document — the create input, or the merged result of
 * a PATCH — for the same reason `findIncompleteSectionMappings` is: a request
 * that switches the channel without supplying a destination has to be checked
 * against what the document will actually become, not against the body alone.
 */
export const findDeliveryDestinationErrors = (
  deliveryChannel: ReportDeliveryChannel,
  deliveryDestination: string | undefined
): Record<string, string> => {
  if (!PHONE_NUMBER_CHANNELS.includes(deliveryChannel)) {
    return {};
  }

  if (!deliveryDestination) {
    return {
      deliveryDestination: `deliveryDestination is required when deliveryChannel is "${deliveryChannel}"`
    };
  }

  return findDeliveryDestinationFormatErrors(deliveryDestination);
};
