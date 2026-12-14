"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Share2,
  ShoppingBag,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { splitPhotoCredits } from "../../shared/photo-credits";
import gc from "./GreenCreator.module.css";

type CommunityPostInteractionItem = {
  interaction_id: string;
  post_id: string;
  user_id: string;
  type: "like" | "comment" | "bookmark";
  comment: string | null;
  created_at: string;
  status: string | null;
  author_name?: string | null;
  author_avatar?: string | null;
};

type CommunityPostItem = {
  post_id: string;
  user_id: string;
  title: string;
  content: string;
  media_type: "JPG" | "PNG" | "MP4";
  media_url: string | null;
  media_urls?: string[];
  type: "community" | "video" | "blog";
  status: "pending" | "approved" | "rejected";
  created_at: string;
  author_name?: string | null;
  author_avatar?: string | null;
  like_count?: number;
  comment_count?: number;
  bookmark_count?: number;
  interactions?: CommunityPostInteractionItem[];
};

type UiComment = {
  id: string;
  userId: string;
  username: string;
  avatar: string;
  text: string;
  createdAt: string;
};

type UiPost = {
  postId: string;
  userId: string;
  title: string;
  content: string;
  cleanBody: string;
  mediaType: "JPG" | "PNG" | "MP4";
  type: "community" | "video" | "blog";
  status: "pending" | "approved" | "rejected";
  authorName: string;
  authorAvatar: string;
  images: string[];
  dateLabel: string;
  createdAt: string;
};

type FeedTab = "all" | "interacted" | "saved" | "own";
type FormatFilter = "all" | "blog" | "video" | "community";
type SortMode = "newest" | "popular";

const BACKEND_TEST_USER_STORAGE_KEY = "backend-testing-user-id";

function formatPostDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Vừa xong";
  const diffMs = Date.now() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin >= 0 && diffMin < 60) {
    return diffMin <= 1 ? "Vừa xong" : `${diffMin} phút trước`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours >= 0 && diffHours < 24) {
    return `${diffHours} giờ trước`;
  }
  return parsed.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "GP";
  return trimmed
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function getStatusBadge(status: UiPost["status"]): {
  label: string;
  tone: "approved" | "pending" | "rejected";
} {
  if (status === "approved") return { label: "Đã duyệt", tone: "approved" };
  if (status === "rejected")
    return { label: "Cần chỉnh sửa", tone: "rejected" };
  return { label: "Chờ duyệt", tone: "pending" };
}

function isVideoMedia(url: string, mediaType: UiPost["mediaType"]): boolean {
  const lower = url.toLowerCase();
  return (
    mediaType === "MP4" || lower.endsWith(".mp4") || lower.includes(".mp4?")
  );
}

const GreenCreator = () => {
  const router = useRouter();
  const showToast = useCartUiStore((state) => state.showToast);
  const authUser = useAuthStore((state) =>
    state.isAuthenticated ? state.user : null,
  );
  const userId = authUser?.user_id ?? "";
  const userName = authUser?.name?.trim() || "Bạn";
  const userAvatar = authUser?.image_url?.trim() || "";

  const [allPosts, setAllPosts] = useState<CommunityPostItem[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [interactionsByPostId, setInteractionsByPostId] = useState<
    Record<string, CommunityPostInteractionItem[]>
  >({});

  const [activeTab, setActiveTab] = useState<FeedTab>("all");
  const [formatFilter, setFormatFilter] = useState<FormatFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [selectedCreatorId, setSelectedCreatorId] = useState<string | null>(
    null,
  );

  const [activeMediaIndexByPostId, setActiveMediaIndexByPostId] = useState<
    Record<string, number>
  >({});
  const [expandedCommentPostId, setExpandedCommentPostId] = useState<
    string | null
  >(null);
  const [commentDraftByPostId, setCommentDraftByPostId] = useState<
    Record<string, string>
  >({});
  const [activeMenuPostId, setActiveMenuPostId] = useState<string | null>(null);
  const [workingPostId, setWorkingPostId] = useState<string | null>(null);
  const [workingInteractionPostId, setWorkingInteractionPostId] = useState<
    string | null
  >(null);

  // Clean Edit & Delete Modals (replacing raw window.prompt / window.confirm)
  const [editingPost, setEditingPost] = useState<UiPost | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [deletingPost, setDeletingPost] = useState<UiPost | null>(null);

  const resolveActorUserId = useCallback(() => {
    if (userId) return userId;
    if (typeof window === "undefined") return "";
    return (
      window.localStorage.getItem(BACKEND_TEST_USER_STORAGE_KEY)?.trim() ?? ""
    );
  }, [userId]);

  // Lock body scroll safely when edit/delete modal is open
  useEffect(() => {
    if (!editingPost && !deletingPost) return;
    return acquireBodyScrollLock();
  }, [editingPost, deletingPost]);

  // Close post dropdown menu on outside click or Escape
  useEffect(() => {
    if (!activeMenuPostId) return;
    const close = () => setActiveMenuPostId(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveMenuPostId(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [activeMenuPostId]);

  const loadFeed = useCallback(
    async (signal?: AbortSignal) => {
      setLoadingPosts(true);
      setLoadError(null);
      try {
        const actor = resolveActorUserId();
        const url = actor
          ? `/api/community/posts?scope=all&userId=${encodeURIComponent(actor)}`
          : "/api/community/posts?scope=all";
        const response = await fetch(url, { signal, cache: "no-store" });
        const data = (await response.json()) as
          CommunityPostItem[] | { error?: string };

        if (!response.ok || !Array.isArray(data)) {
          throw new Error(
            !Array.isArray(data) && data?.error
              ? data.error
              : "Không thể tải bảng tin Green Creator.",
          );
        }

        if (signal?.aborted) return;
        setAllPosts(data);
        const initialInteractions: Record<
          string,
          CommunityPostInteractionItem[]
        > = {};
        for (const item of data) {
          initialInteractions[item.post_id] = Array.isArray(item.interactions)
            ? item.interactions
            : [];
        }
        setInteractionsByPostId(initialInteractions);
      } catch (error) {
        if (signal?.aborted) return;
        setAllPosts([]);
        setLoadError(
          error instanceof Error
            ? error.message
            : "Không thể tải bảng tin Green Creator.",
        );
      } finally {
        if (!signal?.aborted) {
          setLoadingPosts(false);
        }
      }
    },
    [resolveActorUserId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadFeed(controller.signal);
    return () => controller.abort();
  }, [loadFeed]);

  const refreshInteractionsForPost = async (postId: string) => {
    const response = await fetch(
      `/api/community/posts/interactions?postId=${encodeURIComponent(postId)}`,
      { cache: "no-store" },
    );
    const data = (await response.json()) as {
      items?: CommunityPostInteractionItem[];
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || "Không thể đồng bộ tương tác.");
    }
    setInteractionsByPostId((current) => ({
      ...current,
      [postId]: Array.isArray(data.items) ? data.items : [],
    }));
  };

  const promptLogin = (actionText: string) => {
    showToast({
      tone: "error",
      title: "Cần đăng nhập",
      description: `Vui lòng đăng nhập để ${actionText}.`,
      actionLabel: "Đăng nhập",
      actionHref: "/login",
    });
  };

  const handleToggleLike = async (postId: string) => {
    const actorUserId = resolveActorUserId();
    if (!actorUserId) {
      promptLogin("thả tim bài viết này");
      return;
    }
    if (workingInteractionPostId === postId) return;

    const current = interactionsByPostId[postId] ?? [];
    const liked = current.some(
      (item) => item.type === "like" && item.user_id === actorUserId,
    );

    setWorkingInteractionPostId(postId);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: liked ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId,
          userId: actorUserId,
          type: "like",
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể cập nhật lượt thích.");
      }
      await refreshInteractionsForPost(postId);
    } catch (error) {
      showToast({
        tone: "error",
        title: "Không thể tương tác",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setWorkingInteractionPostId(null);
    }
  };

  const handleToggleBookmark = async (postId: string) => {
    const actorUserId = resolveActorUserId();
    if (!actorUserId) {
      promptLogin("lưu bài viết vào danh sách yêu thích");
      return;
    }
    if (workingInteractionPostId === postId) return;

    const current = interactionsByPostId[postId] ?? [];
    const bookmarked = current.some(
      (item) => item.type === "bookmark" && item.user_id === actorUserId,
    );

    setWorkingInteractionPostId(postId);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: bookmarked ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId,
          userId: actorUserId,
          type: "bookmark",
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể cập nhật trạng thái lưu.");
      }
      await refreshInteractionsForPost(postId);
      showToast({
        tone: "success",
        title: bookmarked ? "Đã bỏ lưu bài viết" : "Đã lưu bài viết",
        description: bookmarked
          ? "Bài viết đã được gỡ khỏi mục Đã lưu."
          : "Bạn có thể xem lại bất cứ lúc nào ở mục Đã lưu.",
      });
    } catch (error) {
      showToast({
        tone: "error",
        title: "Không thể lưu bài viết",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setWorkingInteractionPostId(null);
    }
  };

  const handleAddComment = async (postId: string) => {
    const actorUserId = resolveActorUserId();
    if (!actorUserId) {
      promptLogin("gửi bình luận");
      return;
    }
    const draft = (commentDraftByPostId[postId] ?? "").trim();
    if (!draft || workingInteractionPostId === postId) return;

    setWorkingInteractionPostId(postId);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId,
          userId: actorUserId,
          type: "comment",
          comment: draft,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể gửi bình luận.");
      }
      setCommentDraftByPostId((prev) => ({ ...prev, [postId]: "" }));
      await refreshInteractionsForPost(postId);
    } catch (error) {
      showToast({
        tone: "error",
        title: "Gửi bình luận thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setWorkingInteractionPostId(null);
    }
  };

  const handleSharePost = async (post: UiPost) => {
    const shareUrl = `${window.location.origin}/green-creators/${encodeURIComponent(post.postId)}`;
    const shareText = `${post.title} — ${post.authorName} trên GreenPlus`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: post.title,
          text: shareText,
          url: shareUrl,
        });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        showToast({
          tone: "success",
          title: "Đã sao chép liên kết",
          description: "Gửi ngay cho bạn bè cùng khám phá công thức này nhé!",
        });
      }
    } catch {
      // User cancelled native share sheet
    } finally {
      setActiveMenuPostId(null);
    }
  };

  const openEditModal = (post: UiPost) => {
    setEditingPost(post);
    setEditTitle(post.title);
    setEditContent(post.cleanBody || post.content);
    setActiveMenuPostId(null);
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingPost) return;
    const actor = resolveActorUserId();
    const trimmedContent = editContent.trim();
    const trimmedTitle = editTitle.trim();
    if (!actor || !trimmedContent) return;

    setWorkingPostId(editingPost.postId);
    try {
      const response = await fetch("/api/community/posts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: actor,
          postId: editingPost.postId,
          title: trimmedTitle || editingPost.title,
          content: trimmedContent,
          type: editingPost.type,
          mediaType: editingPost.mediaType,
          // Preserve EVERY media URL so editing never wipes photos 2, 3...
          mediaUrls: editingPost.images,
        }),
      });
      const updated = (await response.json()) as
        CommunityPostItem | { error?: string };
      if (!response.ok || !("post_id" in updated)) {
        throw new Error(
          "error" in updated && updated.error
            ? updated.error
            : "Không thể cập nhật bài viết.",
        );
      }

      setAllPosts((prev) =>
        prev.map((item) =>
          item.post_id === editingPost.postId
            ? {
                ...item,
                title: updated.title,
                content: updated.content,
                media_urls: updated.media_urls,
                media_url: updated.media_url,
              }
            : item,
        ),
      );
      setEditingPost(null);
      showToast({
        tone: "success",
        title: "Đã lưu chỉnh sửa",
        description: "Nội dung bài viết của bạn đã được cập nhật.",
      });
    } catch (error) {
      showToast({
        tone: "error",
        title: "Cập nhật thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setWorkingPostId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingPost) return;
    const actor = resolveActorUserId();
    if (!actor) return;

    setWorkingPostId(deletingPost.postId);
    try {
      const response = await fetch("/api/community/posts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: actor,
          postId: deletingPost.postId,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể xóa bài viết.");
      }

      setAllPosts((prev) =>
        prev.filter((item) => item.post_id !== deletingPost.postId),
      );
      setDeletingPost(null);
      showToast({
        tone: "success",
        title: "Đã xóa bài viết",
        description: "Bài viết đã được gỡ khỏi Green Creator.",
      });
    } catch (error) {
      showToast({
        tone: "error",
        title: "Xóa bài viết thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setWorkingPostId(null);
    }
  };

  // Map raw backend rows into rich UI models with real creator names & avatars
  const uiPosts = useMemo<UiPost[]>(() => {
    const actor = resolveActorUserId();
    return allPosts.map((item) => {
      const mediaItems = (item.media_urls ?? [])
        .map((url) => url.trim())
        .filter(Boolean);
      const fallbackUrl = item.media_url?.trim() || "";
      const images = mediaItems.length
        ? mediaItems
        : fallbackUrl
          ? [fallbackUrl]
          : [];
      const cleanBody = splitPhotoCredits(item.content || "").body.trim();
      const authorName =
        item.author_name?.trim() ||
        (item.user_id === actor && actor ? userName : "Thành viên GreenPlus");
      const authorAvatar =
        item.author_avatar?.trim() ||
        (item.user_id === actor && actor ? userAvatar : "");

      return {
        postId: item.post_id,
        userId: item.user_id,
        title: item.title?.trim() || "Chia sẻ cộng đồng",
        content: item.content || "",
        cleanBody,
        mediaType: item.media_type,
        type: item.type,
        status: item.status,
        authorName,
        authorAvatar,
        images,
        dateLabel: formatPostDate(item.created_at),
        createdAt: item.created_at,
      };
    });
  }, [allPosts, resolveActorUserId, userAvatar, userName]);

  const getPostStats = useCallback(
    (postId: string) => {
      const list = interactionsByPostId[postId] ?? [];
      const likes = list.filter((i) => i.type === "like").length;
      const bookmarks = list.filter((i) => i.type === "bookmark").length;
      const comments = list.filter(
        (i) => i.type === "comment" && i.status !== "deleted",
      );
      return {
        likes,
        bookmarks,
        comments,
        total: likes + comments.length + bookmarks,
      };
    },
    [interactionsByPostId],
  );

  // Tab counts (100% real data)
  const tabCounts = useMemo(() => {
    const actor = resolveActorUserId();
    const approved = uiPosts.filter((p) => p.status === "approved");
    const own = actor ? uiPosts.filter((p) => p.userId === actor) : [];
    const interacted = actor
      ? approved.filter((p) =>
          (interactionsByPostId[p.postId] ?? []).some(
            (i) =>
              i.user_id === actor &&
              (i.type === "like" ||
                (i.type === "comment" && i.status !== "deleted")),
          ),
        )
      : [];
    const saved = actor
      ? approved.filter((p) =>
          (interactionsByPostId[p.postId] ?? []).some(
            (i) => i.user_id === actor && i.type === "bookmark",
          ),
        )
      : [];

    return {
      all: approved.length,
      interacted: interacted.length,
      saved: saved.length,
      own: own.length,
    };
  }, [uiPosts, interactionsByPostId, resolveActorUserId]);

  // Real Community Pulse + Top Creators Sidebar
  const communitySummary = useMemo(() => {
    const approved = uiPosts.filter((p) => p.status === "approved");
    const creatorMap = new Map<
      string,
      {
        userId: string;
        name: string;
        avatar: string;
        postCount: number;
        likeCount: number;
      }
    >();

    let totalInteractions = 0;
    for (const post of approved) {
      const stats = getPostStats(post.postId);
      totalInteractions += stats.total;
      const existing = creatorMap.get(post.userId);
      if (existing) {
        existing.postCount += 1;
        existing.likeCount += stats.likes;
      } else {
        creatorMap.set(post.userId, {
          userId: post.userId,
          name: post.authorName,
          avatar: post.authorAvatar,
          postCount: 1,
          likeCount: stats.likes,
        });
      }
    }

    const topCreators = Array.from(creatorMap.values())
      .sort((a, b) => b.postCount - a.postCount || b.likeCount - a.likeCount)
      .slice(0, 5);

    return {
      postCount: approved.length,
      creatorCount: creatorMap.size,
      totalInteractions,
      topCreators,
    };
  }, [uiPosts, getPostStats]);

  const filteredPosts = useMemo<UiPost[]>(() => {
    const actor = resolveActorUserId();
    let list =
      activeTab === "own"
        ? actor
          ? uiPosts.filter((p) => p.userId === actor)
          : []
        : uiPosts.filter((p) => p.status === "approved");

    if (activeTab === "interacted") {
      list = actor
        ? list.filter((p) =>
            (interactionsByPostId[p.postId] ?? []).some(
              (i) =>
                i.user_id === actor &&
                (i.type === "like" ||
                  (i.type === "comment" && i.status !== "deleted")),
            ),
          )
        : [];
    } else if (activeTab === "saved") {
      list = actor
        ? list.filter((p) =>
            (interactionsByPostId[p.postId] ?? []).some(
              (i) => i.user_id === actor && i.type === "bookmark",
            ),
          )
        : [];
    }

    if (formatFilter !== "all") {
      list = list.filter((p) => p.type === formatFilter);
    }

    if (selectedCreatorId) {
      list = list.filter((p) => p.userId === selectedCreatorId);
    }

    const query = searchQuery.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(query) ||
          p.cleanBody.toLowerCase().includes(query) ||
          p.authorName.toLowerCase().includes(query),
      );
    }

    if (sortMode === "popular") {
      return [...list].sort(
        (a, b) => getPostStats(b.postId).total - getPostStats(a.postId).total,
      );
    }

    return list;
  }, [
    activeTab,
    formatFilter,
    selectedCreatorId,
    searchQuery,
    sortMode,
    uiPosts,
    interactionsByPostId,
    resolveActorUserId,
    getPostStats,
  ]);

  const selectedCreatorName = useMemo(() => {
    if (!selectedCreatorId) return null;
    return (
      uiPosts.find((p) => p.userId === selectedCreatorId)?.authorName ??
      "Tác giả"
    );
  }, [selectedCreatorId, uiPosts]);

  const renderCardMedia = (post: UiPost) => {
    if (post.type === "community" && post.images.length === 0) {
      return (
        <div className={gc.textQuoteStage}>
          <h3 className={gc.quoteTitle}>
            <Link
              href={`/green-creators/${post.postId}`}
              onClick={(event) => event.stopPropagation()}
            >
              {post.title}
            </Link>
          </h3>
          {post.cleanBody ? (
            <p className={gc.quoteExcerpt}>{post.cleanBody}</p>
          ) : null}
        </div>
      );
    }

    if (!post.images.length) {
      return (
        <div className={gc.emptyMediaFallback}>
          <ImageIcon size={28} aria-hidden="true" />
          <span>Bài viết cộng đồng</span>
        </div>
      );
    }

    const activeIndex = Math.min(
      activeMediaIndexByPostId[post.postId] ?? 0,
      post.images.length - 1,
    );
    const hasVideoMedia = post.images.some((url) =>
      isVideoMedia(url, post.mediaType),
    );
    const statusBadge = getStatusBadge(post.status);

    return (
      <div
        className={gc.mediaStage}
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className={gc.mediaViewport}
          onClick={() => router.push(`/green-creators/${post.postId}`)}
        >
          <div
            className={gc.carouselTrack}
            style={{ transform: `translateX(-${activeIndex * 100}%)` }}
          >
            {post.images.map((mediaUrl, index) => {
              const video = isVideoMedia(mediaUrl, post.mediaType);
              return (
                <div
                  key={`${post.postId}-${index}`}
                  className={gc.carouselSlide}
                >
                  {video ? (
                    <video
                      src={mediaUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className={gc.mediaVideo}
                      onClick={(event) => event.stopPropagation()}
                    />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={mediaUrl}
                      alt={`${post.title} (${index + 1})`}
                      className={gc.mediaImage}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Video indicator and the author's moderation status only. */}
        {hasVideoMedia || activeTab === "own" ? (
          <div className={gc.mediaBadgesTop}>
            {hasVideoMedia ? (
              <span className={gc.videoIndicator} role="img" aria-label="Video">
                <Play size={12} fill="currentColor" aria-hidden="true" />
              </span>
            ) : null}
            {activeTab === "own" ? (
              <span
                className={`${gc.statusPill} ${
                  statusBadge.tone === "approved"
                    ? gc.statusApproved
                    : statusBadge.tone === "rejected"
                      ? gc.statusRejected
                      : gc.statusPending
                }`}
              >
                {statusBadge.label}
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Top-right Xiaohongshu-style photo counter */}
        {post.images.length > 1 ? (
          <span className={gc.mediaCountPill}>
            {activeIndex + 1}/{post.images.length}
          </span>
        ) : null}

        {post.images.length > 1 ? (
          <>
            <button
              type="button"
              className={`${gc.carouselArrow} ${gc.carouselArrowLeft}`}
              aria-label="Xem ảnh trước"
              onClick={(event) => {
                event.stopPropagation();
                setActiveMediaIndexByPostId((prev) => ({
                  ...prev,
                  [post.postId]:
                    activeIndex === 0
                      ? post.images.length - 1
                      : activeIndex - 1,
                }));
              }}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${gc.carouselArrow} ${gc.carouselArrowRight}`}
              aria-label="Xem ảnh tiếp theo"
              onClick={(event) => {
                event.stopPropagation();
                setActiveMediaIndexByPostId((prev) => ({
                  ...prev,
                  [post.postId]:
                    activeIndex + 1 >= post.images.length ? 0 : activeIndex + 1,
                }));
              }}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <div className={gc.mediaDots}>
              {post.images.map((_, idx) => (
                <button
                  key={`${post.postId}-dot-${idx}`}
                  type="button"
                  aria-label={`Ảnh ${idx + 1}`}
                  className={`${gc.mediaDot}${idx === activeIndex ? ` ${gc.mediaDotActive}` : ""}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setActiveMediaIndexByPostId((prev) => ({
                      ...prev,
                      [post.postId]: idx,
                    }));
                  }}
                />
              ))}
            </div>
          </>
        ) : null}
      </div>
    );
  };

  const actorId = resolveActorUserId();

  return (
    <div className={gc.page}>
      <div className={gc.container}>
        <StorefrontPageHeader
          title="Green Creator"
          description="Cộng đồng ẩm thực sạch, công thức nấu ăn và cảm hứng sống xanh mỗi ngày."
          action={
            <Link
              href="/green-upload"
              className={gc.createButton}
              aria-label="Đăng bài mới"
            >
              <Plus size={18} strokeWidth={2.5} aria-hidden="true" />
              <span>Chia sẻ bài viết</span>
            </Link>
          }
        />

        <main className={gc.main}>
          {/* Two-Column Social Commerce Layout (Main Feed + Community Sidebar) */}
          <div className={gc.workspaceGrid}>
            <div className={gc.feedColumn}>
              {/* 2-Tier Smart Filter & Search Toolbar */}
              <div className={gc.toolbarCard}>
                <div className={gc.toolbarTop}>
                  <div className={gc.mobileTabsRow}>
                    <div
                      className={gc.tabs}
                      role="tablist"
                      aria-label="Bộ lọc bảng tin"
                    >
                      {(
                        [
                          {
                            key: "all",
                            label: "Khám phá",
                            mobileLabel: "Khám phá",
                            count: tabCounts.all,
                          },
                          {
                            key: "interacted",
                            label: "Đã tương tác",
                            mobileLabel: "Tương tác",
                            count: tabCounts.interacted,
                          },
                          {
                            key: "saved",
                            label: "Đã lưu",
                            mobileLabel: "Đã lưu",
                            count: tabCounts.saved,
                          },
                          {
                            key: "own",
                            label: "Bài của tôi",
                            mobileLabel: "Của tôi",
                            count: tabCounts.own,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={activeTab === tab.key}
                          className={`${gc.tabBtn}${activeTab === tab.key ? ` ${gc.tabBtnActive}` : ""}`}
                          onClick={() => {
                            setActiveTab(tab.key);
                            if (tab.key === "own") setSelectedCreatorId(null);
                          }}
                        >
                          <span className={gc.tabLabelDesktop}>
                            {tab.label}
                          </span>
                          <span className={gc.tabLabelMobile}>
                            {tab.mobileLabel}
                          </span>
                          {!loadingPosts ? (
                            <span
                              className={`${gc.tabCount}${tab.count === 0 ? ` ${gc.tabCountZero}` : ""}`}
                            >
                              {tab.count}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className={`${gc.mobileSearchToggle}${mobileSearchOpen || searchQuery.trim() ? ` ${gc.mobileSearchToggleActive}` : ""}`}
                      aria-label={
                        mobileSearchOpen ? "Đóng tìm kiếm" : "Tìm bài viết"
                      }
                      aria-expanded={
                        mobileSearchOpen || searchQuery.trim().length > 0
                      }
                      onClick={() => {
                        if (mobileSearchOpen && searchQuery.trim()) {
                          setSearchQuery("");
                          setMobileSearchOpen(false);
                        } else {
                          setMobileSearchOpen((prev) => !prev);
                        }
                      }}
                    >
                      {mobileSearchOpen ? (
                        <X size={16} aria-hidden="true" />
                      ) : (
                        <Search size={16} aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <div
                    className={`${gc.searchBox}${mobileSearchOpen || searchQuery.trim() ? ` ${gc.searchBoxOpenMobile}` : ""}`}
                  >
                    <Search size={17} aria-hidden="true" />
                    <input
                      type="search"
                      placeholder="Tìm món ngon, công thức, tác giả…"
                      aria-label="Tìm bài viết trên Green Creator"
                      className={gc.searchInput}
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                    />
                  </div>
                </div>

                <div className={gc.toolbarBottom}>
                  <div
                    className={gc.formatPills}
                    role="group"
                    aria-label="Lọc theo định dạng"
                  >
                    {(
                      [
                        {
                          key: "all",
                          label: "Tất cả",
                          mobileLabel: "Tất cả",
                        },
                        {
                          key: "blog",
                          label: "Có ảnh",
                          mobileLabel: "Có ảnh",
                        },
                        { key: "video", label: "Video", mobileLabel: "Video" },
                        {
                          key: "community",
                          label: "Văn bản",
                          mobileLabel: "Văn bản",
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={formatFilter === item.key}
                        className={`${gc.formatPill}${formatFilter === item.key ? ` ${gc.formatPillActive}` : ""}`}
                        onClick={() => setFormatFilter(item.key)}
                      >
                        <span className={gc.tabLabelDesktop}>{item.label}</span>
                        <span className={gc.tabLabelMobile}>
                          {item.mobileLabel}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div
                    className={gc.sortGroup}
                    role="group"
                    aria-label="Sắp xếp"
                  >
                    <button
                      type="button"
                      aria-pressed={sortMode === "newest"}
                      className={`${gc.sortBtn}${sortMode === "newest" ? ` ${gc.sortBtnActive}` : ""}`}
                      onClick={() => setSortMode("newest")}
                    >
                      Mới nhất
                    </button>
                    <button
                      type="button"
                      aria-pressed={sortMode === "popular"}
                      className={`${gc.sortBtn}${sortMode === "popular" ? ` ${gc.sortBtnActive}` : ""}`}
                      onClick={() => setSortMode("popular")}
                    >
                      <TrendingUp size={13} aria-hidden="true" />
                      <span>Nổi bật</span>
                    </button>
                  </div>
                </div>

                {selectedCreatorId ? (
                  <div className={gc.activeFilterBar}>
                    <span>
                      Đang xem bài viết của{" "}
                      <strong>{selectedCreatorName}</strong>
                    </span>
                    <button
                      type="button"
                      className={gc.clearFilterBtn}
                      onClick={() => setSelectedCreatorId(null)}
                    >
                      <X size={13} aria-hidden="true" />
                      <span>Bỏ lọc</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Mobile-only Horizontal Top Green Creators Avatar Strip (Instagram Stories / Xiaohongshu style) */}
              {!loadingPosts && communitySummary.topCreators.length > 0 ? (
                <section
                  className={gc.mobileCreatorsStrip}
                  aria-label="Top Green Creators"
                >
                  <button
                    type="button"
                    className={`${gc.mobileCreatorItem}${!selectedCreatorId ? ` ${gc.mobileCreatorItemActive}` : ""}`}
                    aria-pressed={!selectedCreatorId}
                    onClick={() => setSelectedCreatorId(null)}
                  >
                    <span className={gc.mobileCreatorRing}>
                      <span className={gc.mobileCreatorAll}>
                        <Sparkles size={16} aria-hidden="true" />
                      </span>
                    </span>
                    <span className={gc.mobileCreatorName}>Tất cả</span>
                  </button>
                  {communitySummary.topCreators.map((creator) => {
                    const active = selectedCreatorId === creator.userId;
                    return (
                      <button
                        key={creator.userId}
                        type="button"
                        className={`${gc.mobileCreatorItem}${active ? ` ${gc.mobileCreatorItemActive}` : ""}`}
                        aria-pressed={active}
                        onClick={() => {
                          setActiveTab("all");
                          setSelectedCreatorId((prev) =>
                            prev === creator.userId ? null : creator.userId,
                          );
                        }}
                      >
                        <span className={gc.mobileCreatorRing}>
                          <span className={gc.mobileCreatorAvatar}>
                            {creator.avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={creator.avatar} alt={creator.name} />
                            ) : (
                              <span>{getInitials(creator.name)}</span>
                            )}
                          </span>
                        </span>
                        <span className={gc.mobileCreatorName}>
                          {creator.name}
                        </span>
                      </button>
                    );
                  })}
                </section>
              ) : null}

              {/* Feed Body: Loading Skeleton / Error / Empty / Editorial Grid */}
              {loadingPosts ? (
                <div className={gc.feedGrid} aria-busy="true">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className={gc.skeletonCard}>
                      <div className={gc.skeletonMedia} />
                      <div className={gc.skeletonBody}>
                        <div className={gc.skeletonLine} />
                        <div
                          className={`${gc.skeletonLine} ${gc.skeletonShort}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : loadError ? (
                <div className={gc.emptyState} role="alert">
                  <p>{loadError}</p>
                  <button
                    type="button"
                    className={gc.emptyCta}
                    onClick={() => void loadFeed()}
                  >
                    Thử tải lại
                  </button>
                </div>
              ) : filteredPosts.length === 0 ? (
                <div className={gc.emptyState}>
                  <Compass
                    size={32}
                    className={gc.emptyIcon}
                    aria-hidden="true"
                  />
                  <h3>
                    {activeTab === "own" && !actorId
                      ? "Đăng nhập để xem bài viết của bạn"
                      : activeTab === "own"
                        ? "Bạn chưa chia sẻ bài viết nào"
                        : activeTab === "saved"
                          ? "Chưa có bài viết nào được lưu"
                          : "Chưa tìm thấy bài viết phù hợp"}
                  </h3>
                  <p>
                    {activeTab === "own" && !actorId
                      ? "Hãy đăng nhập tài khoản GreenPlus để đăng bài và theo dõi trạng thái duyệt."
                      : "Hãy chia sẻ công thức nấu ăn ngon hoặc thử đổi bộ lọc tìm kiếm khác nhé!"}
                  </p>
                  {activeTab === "own" && !actorId ? (
                    <Link href="/login" className={gc.emptyCta}>
                      Đăng nhập ngay
                    </Link>
                  ) : (
                    <Link href="/green-upload" className={gc.emptyCta}>
                      <Plus size={16} aria-hidden="true" />
                      <span>Viết bài đầu tiên</span>
                    </Link>
                  )}
                </div>
              ) : (
                <div className={gc.feedGrid}>
                  {filteredPosts.map((post) => {
                    const postInteractions =
                      interactionsByPostId[post.postId] ?? [];
                    const stats = getPostStats(post.postId);
                    const likedByMe = Boolean(
                      actorId &&
                      postInteractions.some(
                        (item) =>
                          item.type === "like" && item.user_id === actorId,
                      ),
                    );
                    const savedByMe = Boolean(
                      actorId &&
                      postInteractions.some(
                        (item) =>
                          item.type === "bookmark" && item.user_id === actorId,
                      ),
                    );
                    const latestComments: UiComment[] = stats.comments
                      .slice(-2)
                      .map((item) => ({
                        id: item.interaction_id,
                        userId: item.user_id,
                        username:
                          item.author_name?.trim() ||
                          (item.user_id === actorId && actorId
                            ? userName
                            : "Thành viên GreenPlus"),
                        avatar: item.author_avatar?.trim() || "",
                        text: item.comment ?? "",
                        createdAt: item.created_at,
                      }));
                    const isOwnPost = Boolean(
                      actorId && post.userId === actorId,
                    );
                    const commentExpanded =
                      expandedCommentPostId === post.postId;
                    const commentDraft =
                      commentDraftByPostId[post.postId] ?? "";
                    const statusBadge = getStatusBadge(post.status);

                    return (
                      <article
                        key={post.postId}
                        className={gc.postCard}
                        onClick={() =>
                          router.push(`/green-creators/${post.postId}`)
                        }
                      >
                        {renderCardMedia(post)}

                        <div className={gc.cardBody}>
                          {/* Author Header */}
                          <div className={gc.postHeader}>
                            <button
                              type="button"
                              className={gc.authorInfoBtn}
                              onClick={(event) => {
                                event.stopPropagation();
                                setActiveTab("all");
                                setSelectedCreatorId((prev) =>
                                  prev === post.userId ? null : post.userId,
                                );
                              }}
                              title={`Xem các bài viết của ${post.authorName}`}
                            >
                              <div className={gc.avatar}>
                                {post.authorAvatar ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={post.authorAvatar}
                                    alt={post.authorName}
                                  />
                                ) : (
                                  <span>{getInitials(post.authorName)}</span>
                                )}
                              </div>
                              <div className={gc.authorMeta}>
                                <span className={gc.authorName}>
                                  {post.authorName}
                                </span>
                                <span className={gc.postDate}>
                                  {post.dateLabel}
                                </span>
                              </div>
                            </button>

                            <div className={gc.headerRight}>
                              {activeTab === "own" &&
                              post.images.length === 0 ? (
                                <span
                                  className={`${gc.statusPillInline} ${
                                    statusBadge.tone === "approved"
                                      ? gc.statusApproved
                                      : statusBadge.tone === "rejected"
                                        ? gc.statusRejected
                                        : gc.statusPending
                                  }`}
                                >
                                  {statusBadge.label}
                                </span>
                              ) : null}

                              <div className={gc.menuWrap}>
                                <button
                                  type="button"
                                  className={gc.moreButton}
                                  aria-label="Tùy chọn bài đăng"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setActiveMenuPostId((prev) =>
                                      prev === post.postId ? null : post.postId,
                                    );
                                  }}
                                >
                                  <MoreHorizontal
                                    size={18}
                                    aria-hidden="true"
                                  />
                                </button>

                                {activeMenuPostId === post.postId ? (
                                  <div
                                    className={gc.dropdownMenu}
                                    onClick={(event) => event.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      className={gc.dropdownItem}
                                      onClick={() => void handleSharePost(post)}
                                    >
                                      <Share2 size={14} aria-hidden="true" />
                                      <span>Sao chép liên kết</span>
                                    </button>
                                    {isOwnPost ? (
                                      <>
                                        <button
                                          type="button"
                                          className={gc.dropdownItem}
                                          onClick={() => openEditModal(post)}
                                          disabled={
                                            workingPostId === post.postId
                                          }
                                        >
                                          <Pencil
                                            size={14}
                                            aria-hidden="true"
                                          />
                                          <span>Chỉnh sửa bài viết</span>
                                        </button>
                                        <button
                                          type="button"
                                          className={`${gc.dropdownItem} ${gc.dropdownItemDanger}`}
                                          onClick={() => {
                                            setActiveMenuPostId(null);
                                            setDeletingPost(post);
                                          }}
                                          disabled={
                                            workingPostId === post.postId
                                          }
                                        >
                                          <Trash2
                                            size={14}
                                            aria-hidden="true"
                                          />
                                          <span>Xóa bài viết</span>
                                        </button>
                                      </>
                                    ) : null}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          {/* Title & Excerpt (skip duplicating for pure text quote card) */}
                          {!(
                            post.type === "community" &&
                            post.images.length === 0
                          ) ? (
                            <>
                              <h3 className={gc.postTitle}>
                                <Link
                                  href={`/green-creators/${post.postId}`}
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  {post.title}
                                </Link>
                              </h3>
                              {post.cleanBody ? (
                                <p className={gc.postExcerpt}>
                                  {post.cleanBody}
                                </p>
                              ) : null}
                            </>
                          ) : null}

                          {/* Xiaohongshu-style Compact Mobile Card Footer (hidden on Desktop >= 768px) */}
                          <div className={gc.mobileCardFooter}>
                            <div className={gc.mobileCardAuthor}>
                              <span className={gc.mobileCardAvatar}>
                                {post.authorAvatar ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={post.authorAvatar}
                                    alt={post.authorName}
                                  />
                                ) : (
                                  <span>{getInitials(post.authorName)}</span>
                                )}
                              </span>
                              <span className={gc.mobileCardAuthorName}>
                                {post.authorName}
                              </span>
                            </div>

                            <button
                              type="button"
                              className={`${gc.mobileCardLikeBtn}${likedByMe ? ` ${gc.actionLiked}` : ""}`}
                              aria-label="Thích bài đăng"
                              aria-pressed={likedByMe}
                              disabled={
                                workingInteractionPostId === post.postId
                              }
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleToggleLike(post.postId);
                              }}
                            >
                              <Heart
                                size={13}
                                fill={likedByMe ? "currentColor" : "none"}
                                aria-hidden="true"
                              />
                              <span>{stats.likes}</span>
                            </button>
                          </div>

                          {/* Action Bar */}
                          <div className={gc.actionsBar}>
                            <div className={gc.actionGroup}>
                              <button
                                type="button"
                                className={`${gc.actionBtn}${likedByMe ? ` ${gc.actionLiked}` : ""}`}
                                aria-label="Thích bài đăng"
                                disabled={
                                  workingInteractionPostId === post.postId
                                }
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleToggleLike(post.postId);
                                }}
                              >
                                <Heart
                                  size={17}
                                  fill={likedByMe ? "currentColor" : "none"}
                                  aria-hidden="true"
                                />
                                <span>{stats.likes}</span>
                              </button>

                              <button
                                type="button"
                                className={`${gc.actionBtn}${commentExpanded ? ` ${gc.actionActive}` : ""}`}
                                aria-label="Bình luận bài đăng"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setExpandedCommentPostId((prev) =>
                                    prev === post.postId ? null : post.postId,
                                  );
                                }}
                              >
                                <MessageCircle size={17} aria-hidden="true" />
                                <span>{stats.comments.length}</span>
                              </button>

                              <button
                                type="button"
                                className={gc.actionBtn}
                                aria-label="Chia sẻ bài đăng"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleSharePost(post);
                                }}
                              >
                                <Share2 size={16} aria-hidden="true" />
                              </button>
                            </div>

                            <button
                              type="button"
                              className={`${gc.actionBtn}${savedByMe ? ` ${gc.actionSaved}` : ""}`}
                              aria-label="Lưu bài đăng"
                              disabled={
                                workingInteractionPostId === post.postId
                              }
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleToggleBookmark(post.postId);
                              }}
                            >
                              <Bookmark
                                size={17}
                                fill={savedByMe ? "currentColor" : "none"}
                                aria-hidden="true"
                              />
                            </button>
                          </div>

                          {/* Compact Comment Preview */}
                          {latestComments.length > 0 ? (
                            <div className={gc.commentPreviewList}>
                              {latestComments.map((comment) => (
                                <p
                                  key={comment.id}
                                  className={gc.commentPreviewItem}
                                >
                                  <strong>{comment.username}</strong>{" "}
                                  <span>{comment.text}</span>
                                </p>
                              ))}
                            </div>
                          ) : null}

                          {/* Inline Quick Comment Input */}
                          {commentExpanded ? (
                            <div
                              className={gc.commentComposer}
                              onClick={(event) => event.stopPropagation()}
                            >
                              <input
                                type="text"
                                className={gc.commentInput}
                                value={commentDraft}
                                placeholder={
                                  actorId
                                    ? "Viết bình luận chia sẻ cảm nhận…"
                                    : "Đăng nhập để bình luận…"
                                }
                                onChange={(event) =>
                                  setCommentDraftByPostId((prev) => ({
                                    ...prev,
                                    [post.postId]: event.target.value,
                                  }))
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    event.preventDefault();
                                    void handleAddComment(post.postId);
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className={gc.commentSendBtn}
                                aria-label="Gửi bình luận"
                                disabled={
                                  !commentDraft.trim() ||
                                  workingInteractionPostId === post.postId
                                }
                                onClick={() =>
                                  void handleAddComment(post.postId)
                                }
                              >
                                <Send size={15} aria-hidden="true" />
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Community & Social Commerce Sidebar (Desktop) */}
            <aside className={gc.sidebar} aria-label="Cộng đồng GreenPlus">
              {/* Community Pulse Card */}
              <div className={gc.pulseCard}>
                <div className={gc.pulseHeader}>
                  <span className={gc.pulseBadge}>
                    <Sparkles size={13} aria-hidden="true" />
                    <span>CỘNG ĐỒNG SỐNG XANH</span>
                  </span>
                  <h3>Cùng lan tỏa cảm hứng bữa cơm sạch mỗi ngày</h3>
                </div>
                <div className={gc.pulseStats}>
                  <div>
                    <strong>{communitySummary.postCount}</strong>
                    <span>Bài viết</span>
                  </div>
                  <div>
                    <strong>{communitySummary.creatorCount}</strong>
                    <span>Creators</span>
                  </div>
                  <div>
                    <strong>{communitySummary.totalInteractions}</strong>
                    <span>Tương tác</span>
                  </div>
                </div>
              </div>

              {/* Top Creators Leaderboard (100% real data) */}
              {communitySummary.topCreators.length > 0 ? (
                <div className={gc.sideCard}>
                  <div className={gc.sideCardHead}>
                    <Users size={16} aria-hidden="true" />
                    <h4>Top Green Creators</h4>
                  </div>
                  <ul className={gc.creatorList}>
                    {communitySummary.topCreators.map((creator, idx) => {
                      const active = selectedCreatorId === creator.userId;
                      return (
                        <li key={creator.userId}>
                          <button
                            type="button"
                            className={`${gc.creatorRow}${active ? ` ${gc.creatorRowActive}` : ""}`}
                            onClick={() => {
                              setActiveTab("all");
                              setSelectedCreatorId((prev) =>
                                prev === creator.userId ? null : creator.userId,
                              );
                            }}
                          >
                            <span className={gc.creatorRank}>{idx + 1}</span>
                            <div className={gc.creatorAvatar}>
                              {creator.avatar ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={creator.avatar} alt={creator.name} />
                              ) : (
                                <span>{getInitials(creator.name)}</span>
                              )}
                            </div>
                            <div className={gc.creatorMeta}>
                              <strong>{creator.name}</strong>
                              <span>
                                {creator.postCount} bài · {creator.likeCount}{" "}
                                thích
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {/* Social Commerce Bridge Card */}
              <div className={gc.sideCard}>
                <div className={gc.sideCardHead}>
                  <ShoppingBag size={16} aria-hidden="true" />
                  <h4>Từ công thức đến bếp nhà</h4>
                </div>
                <p className={gc.bridgeText}>
                  Chọn ngay rau củ tươi sạch chuẩn nguồn gốc hoặc nhờ Trợ lý AI
                  lên thực đơn từ nguyên liệu sẵn có.
                </p>
                <div className={gc.bridgeActions}>
                  <Link href="/dashboard" className={gc.bridgePrimary}>
                    <span>Đi chợ nông sản sạch</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <Link href="/ai/recipes" className={gc.bridgeSecondary}>
                    <Sparkles size={14} aria-hidden="true" />
                    <span>Gợi ý thực đơn AI</span>
                  </Link>
                </div>
              </div>
            </aside>
          </div>
        </main>
      </div>

      {/* Edit Post Modal (keeps all multi-photo mediaUrls intact!) */}
      {editingPost ? (
        <div className={gc.modalBackdrop} onClick={() => setEditingPost(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Chỉnh sửa bài viết"
            className={gc.modalCard}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={gc.modalHeader}>
              <div>
                <h3>Chỉnh sửa bài viết</h3>
                <p>
                  Cập nhật tiêu đề và nội dung — giữ nguyên toàn bộ ảnh/video.
                </p>
              </div>
              <button
                type="button"
                className={gc.modalCloseBtn}
                aria-label="Đóng"
                onClick={() => setEditingPost(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form
              className={gc.modalForm}
              onSubmit={(event) => void handleSaveEdit(event)}
            >
              <label className={gc.modalField}>
                <div className={gc.modalLabelRow}>
                  <span>Tiêu đề</span>
                  <small>{editTitle.length}/200</small>
                </div>
                <input
                  type="text"
                  maxLength={200}
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  className={gc.modalInput}
                  placeholder="Nhập tiêu đề bài viết…"
                />
              </label>

              <label className={gc.modalField}>
                <div className={gc.modalLabelRow}>
                  <span>Nội dung *</span>
                  <small>{editContent.length}/1000</small>
                </div>
                <textarea
                  rows={5}
                  maxLength={1000}
                  required
                  value={editContent}
                  onChange={(event) => setEditContent(event.target.value)}
                  className={gc.modalTextarea}
                  placeholder="Chia sẻ công thức hoặc câu chuyện của bạn…"
                />
              </label>

              <div className={gc.modalActions}>
                <button
                  type="button"
                  className={gc.modalCancelBtn}
                  onClick={() => setEditingPost(null)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={gc.modalSaveBtn}
                  disabled={
                    !editContent.trim() || workingPostId === editingPost.postId
                  }
                >
                  {workingPostId === editingPost.postId
                    ? "Đang lưu…"
                    : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {/* Confirm Delete Modal */}
      {deletingPost ? (
        <div className={gc.modalBackdrop} onClick={() => setDeletingPost(null)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận xóa bài viết"
            className={`${gc.modalCard} ${gc.modalCardSmall}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={gc.modalHeader}>
              <div>
                <h3>Xóa bài viết này?</h3>
                <p>
                  “{deletingPost.title}” sẽ bị gỡ khỏi cộng đồng Green Creator
                  và không thể khôi phục.
                </p>
              </div>
              <button
                type="button"
                className={gc.modalCloseBtn}
                aria-label="Đóng"
                onClick={() => setDeletingPost(null)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className={gc.modalActions}>
              <button
                type="button"
                className={gc.modalCancelBtn}
                onClick={() => setDeletingPost(null)}
              >
                Giữ lại
              </button>
              <button
                type="button"
                className={gc.modalDangerBtn}
                disabled={workingPostId === deletingPost.postId}
                onClick={() => void handleConfirmDelete()}
              >
                {workingPostId === deletingPost.postId
                  ? "Đang xóa…"
                  : "Xóa bài viết"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
};

export default GreenCreator;
