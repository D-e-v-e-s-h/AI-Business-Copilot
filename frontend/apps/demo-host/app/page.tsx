import { testSession } from "../lib/test-session";
import { WidgetEmbed } from "./widget-embed";

/**
 * A pretend customer website. Everything on it is scenery except the widget
 * embed: the point is to exercise the real integration path - script tag,
 * `AIBusinessCopilot.init`, `tokenProvider` - without needing a real customer.
 *
 * Note there is no sign-in here. The page presents itself as *already*
 * authenticated, because that is the state a customer application is in by the
 * time it embeds the widget.
 */
const DemoHostPage = () => (
  <main>
    <h1>Northwind Supplies</h1>
    <p>
      A stand-in for a customer&rsquo;s existing web application. It has its own users, its own login
      and its own tokens, none of which belong to the AI Business Copilot.
    </p>

    <h2>Simulated session</h2>
    <ul>
      <li>
        User: <code>{testSession.displayName}</code>
      </li>
      <li>
        applicationId: <code>{testSession.applicationId}</code>
      </li>
      <li>
        Backend: <code>{testSession.apiBaseUrl}</code>
      </li>
      <li>
        Customer token: <code>{testSession.token === null ? "not configured" : "configured"}</code>
      </li>
    </ul>

    <p>
      This session is a development fixture standing in for the customer&rsquo;s own authentication.
      The Copilot has no login of its own and issues no tokens; it only validates the one this
      application supplies through <code>tokenProvider()</code>.
    </p>

    <h2>Embedded widget</h2>
    <WidgetEmbed />
  </main>
);

export default DemoHostPage;
