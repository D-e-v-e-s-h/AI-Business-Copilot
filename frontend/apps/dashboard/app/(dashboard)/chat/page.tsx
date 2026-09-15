import { ChatWorkspace } from "../../../features/chat/chat-workspace";

/**
 * Chat. A thin Server Component: the workspace holds the selected application,
 * conversation and composer state, so the client boundary starts one level down.
 */
const ChatPage = () => <ChatWorkspace />;

export default ChatPage;
