import { AppError } from "../../core/errors";
import { CommunityPostRepository } from "./community-post.repository";
import {
  CreateCommunityPostInteractionInput,
  DeleteCommunityPostInteractionInput,
  CommunityPostInteractionSummary,
  UpdateCommunityPostInteractionInput,
} from "./community-post.types";
import {
  CommunityPostInteractionRepository,
  toCommunityPostInteractionSummary,
} from "./community-post-interaction.repository";

export class CommunityPostInteractionService {
  private readonly repository = new CommunityPostInteractionRepository();
  private readonly postRepository = new CommunityPostRepository();

  async listByPostId(
    postId: string,
  ): Promise<CommunityPostInteractionSummary[]> {
    if (!postId.trim()) {
      throw new AppError("postId is required", 400);
    }

    const rows = await this.repository.listByPostId(postId.trim());
    const summaries = rows.map(toCommunityPostInteractionSummary);
    const profiles = await this.postRepository
      .listAuthorProfiles(summaries.map((item) => item.user_id))
      .catch(() => ({} as Record<string, { name: string | null; image_url: string | null }>));

    return summaries.map((item) => {
      const profile = profiles[item.user_id];
      return {
        ...item,
        author_name: profile?.name ?? null,
        author_avatar: profile?.image_url ?? null,
      };
    });
  }

  async addInteraction(
    input: CreateCommunityPostInteractionInput,
  ): Promise<CommunityPostInteractionSummary | null> {
    const postId = input.postId.trim();
    const userId = input.userId.trim();

    if (!postId || !userId) {
      throw new AppError("postId and userId are required", 400);
    }

    if (input.type === "like" || input.type === "bookmark") {
      const existing = await this.repository.findByType(
        postId,
        userId,
        input.type,
      );
      if (existing) {
        return toCommunityPostInteractionSummary(existing);
      }

      const created = await this.repository.create({
        postId,
        userId,
        type: input.type,
        status: "active",
      });

      return toCommunityPostInteractionSummary(created);
    }

    const comment = (input.comment ?? "").trim();
    if (!comment) {
      throw new AppError("comment is required", 400);
    }

    const created = await this.repository.create({
      postId,
      userId,
      type: "comment",
      comment,
      status: "active",
    });

    return toCommunityPostInteractionSummary(created);
  }

  async editComment(
    input: UpdateCommunityPostInteractionInput,
  ): Promise<CommunityPostInteractionSummary> {
    if (!input.interactionId.trim() || !input.userId.trim()) {
      throw new AppError("interactionId and userId are required", 400);
    }

    const comment = input.comment.trim();
    if (!comment) {
      throw new AppError("comment is required", 400);
    }

    const updated = await this.repository.updateComment({
      interactionId: input.interactionId.trim(),
      userId: input.userId.trim(),
      comment,
    });

    if (!updated) {
      throw new AppError("Comment not found", 404);
    }

    return toCommunityPostInteractionSummary(updated);
  }

  async deleteInteraction(
    input: DeleteCommunityPostInteractionInput,
  ): Promise<{ success: true }> {
    const userId = input.userId.trim();
    if (!userId) {
      throw new AppError("userId is required", 400);
    }

    if (input.type === "like" || input.type === "bookmark") {
      if (!input.postId?.trim()) {
        throw new AppError("postId is required", 400);
      }

      await this.repository.deleteByType({
        postId: input.postId.trim(),
        userId,
        type: input.type,
      });
      return { success: true };
    }

    if (!input.interactionId?.trim()) {
      throw new AppError("interactionId is required", 400);
    }

    const deleted = await this.repository.markCommentDeleted({
      interactionId: input.interactionId.trim(),
      userId,
    });

    if (!deleted) {
      throw new AppError("Comment not found", 404);
    }

    return { success: true };
  }
}

export const communityPostInteractionService =
  new CommunityPostInteractionService();
