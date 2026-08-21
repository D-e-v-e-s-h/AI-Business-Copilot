import { AppError } from "../../../shared/errors/app-error.js";
import { ERROR_CODES } from "../../../shared/errors/error-codes.js";
import type { AiWorkflowRunner } from "../domain/ports/ai-workflow-runner.js";
import type { ApplicationLookup } from "../domain/ports/application-lookup.js";

export type SendChatMessageInput = {
  message: string;
  companyId: string;
  applicationId: string;
  userId: string;
};

export type SendChatMessageResult = {
  message: string;
};

/**
 * Exposes the Milestone 11 LangGraph workflow over Chat
 * (Architecture_Design.excalidraw: "POST /api/chat/applications/:applicationId/messages").
 * Conversation/message persistence is explicitly out of scope for this
 * milestone — this only validates the application, runs the workflow, and
 * returns its final response.
 */
export class SendChatMessageUseCase {
  public constructor(
    private readonly applicationLookup: ApplicationLookup,
    private readonly aiWorkflowRunner: AiWorkflowRunner
  ) {}

  public async execute(input: SendChatMessageInput): Promise<SendChatMessageResult> {
    // Throws 404 NOT_FOUND when applicationId does not exist or belongs to a different company.
    await this.applicationLookup.execute(input.companyId, input.applicationId);

    const state = await this.aiWorkflowRunner.execute({
      userMessage: input.message,
      companyId: input.companyId,
      applicationId: input.applicationId,
      userId: input.userId
    });

    if (!state.finalResponse) {
      throw new AppError("The AI workflow did not produce a response.", 500, ERROR_CODES.INTERNAL_SERVER_ERROR);
    }

    return { message: state.finalResponse };
  }
}
