/**
 * Widget Bootstrap -> Create Host Element -> Attach Shadow DOM
 * (Architecture_Design.excalidraw).
 *
 * Purpose of the Shadow DOM: prevent the customer's CSS and JavaScript from
 * breaking the widget UI. `mode: "closed"` goes one step further - the
 * customer's scripts cannot reach in through `hostElement.shadowRoot` either.
 *
 * `all: initial` on the mount container resets every inherited property, so a
 * customer page that sets, say, `line-height: 3` on `*` cannot leak it inside.
 */

export const HOST_ELEMENT_ID = "ai-business-copilot-widget-host";

export interface WidgetHost {
  hostElement: HTMLElement;
  shadowRoot: ShadowRoot;
  mountPoint: HTMLElement;
  remove: () => void;
}

export const createWidgetHost = (): WidgetHost => {
  const existing = document.getElementById(HOST_ELEMENT_ID);

  if (existing !== null) {
    existing.remove();
  }

  const hostElement = document.createElement("div");
  hostElement.id = HOST_ELEMENT_ID;
  // The host itself must not affect the customer's layout; the widget's own
  // fixed-position elements live inside the shadow root.
  hostElement.style.all = "initial";
  hostElement.style.position = "fixed";
  hostElement.style.zIndex = "2147483000";
  hostElement.style.inset = "auto";

  const shadowRoot = hostElement.attachShadow({ mode: "closed" });

  const mountPoint = document.createElement("div");
  mountPoint.style.all = "initial";
  shadowRoot.append(mountPoint);

  document.body.append(hostElement);

  return {
    hostElement,
    shadowRoot,
    mountPoint,
    remove: () => {
      hostElement.remove();
    }
  };
};
