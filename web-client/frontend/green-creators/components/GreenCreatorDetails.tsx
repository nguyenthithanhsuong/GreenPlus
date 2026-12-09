"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useVisualViewportBottom } from "../../shared/useVisualViewportBottom";
import {
  ArrowRight,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Film,
  Heart,
  MessageCircle,
  Pencil,
  Send,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import { acquireBodyScrollLock } from "../../shared/body-scroll-lock";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { splitPhotoCredits } from "../../shared/photo-credits";
import styles from "./GreenCreatorDetails.module.css";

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
  interactions?: CommunityPostInteractionItem[];
};

type GreenCreatorDetailsProps = {
  postId: string;
};

function formatDateTimeVi(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Vừa xong";
  return parsed.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateShort(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getMediaItems(post: CommunityPostItem): string[] {
  const items = (post.media_urls ?? [])
    .map((url) => url.trim())
    .filter(Boolean);
  const fallback = post.media_url?.trim() ?? "";
  if (!items.length && fallback) return [fallback];
  return items;
}

function isVideoUrl(
  url: string,
  mediaType: CommunityPostItem["media_type"],
): boolean {
  const normalized = url.toLowerCase();
  return (
    mediaType === "MP4" ||
    normalized.endsWith(".mp4") ||
    normalized.includes(".mp4?")
  );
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

function getStatusBadge(status: CommunityPostItem["status"]): {
  label: string;
  tone: "approved" | "pending" | "rejected";
} {
  if (status === "approved") return { label: "Đã duyệt", tone: "approved" };
  if (status === "rejected")
    return { label: "Cần chỉnh sửa", tone: "rejected" };
  return { label: "Chờ duyệt", tone: "pending" };
}

export default function GreenCreatorDetails({
  postId,
}: GreenCreatorDetailsProps) {
  const router = useRouter();
  const showToast = useCartUiStore((state) => state.showToast);
  const authUser = useAuthStore((state) =>
    state.isAuthenticated ? state.user : null,
  );
  const currentUserId = authUser?.user_id ?? "";
  const currentUserName = authUser?.name?.trim() || "Bạn";
  const currentUserAvatar = authUser?.image_url?.trim() || "";

  const [allPosts, setAllPosts] = useState<CommunityPostItem[]>([]);
  const [interactions, setInteractions] = useState<
    CommunityPostInteractionItem[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);

  const [newComment, setNewComment] = useState("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentValue, setEditingCommentValue] = useState("");
  const [interactionBusy, setInteractionBusy] = useState(false);

  // Owner post edit/delete modals
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [postMutationBusy, setPostMutationBusy] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const mobileComposerRef = useRef<HTMLDivElement>(null);
  useVisualViewportBottom(mobileComposerRef);

  useEffect(() => {
    if (!editModalOpen && !deleteModalOpen) return;
    return acquireBodyScrollLock();
  }, [editModalOpen, deleteModalOpen]);

  const post = useMemo(
    () => allPosts.find((item) => item.post_id === postId) ?? null,
    [allPosts, postId],
  );

  const relatedPosts = useMemo(
    () =>
      allPosts
        .filter((item) => item.post_id !== postId && item.status === "approved")
        .slice(0, 3),
    [allPosts, postId],
  );

  const mediaItems = useMemo(() => (post ? getMediaItems(post) : []), [post]);
  const hasMedia = Boolean(
    post && post.type !== "community" && mediaItems.length > 0,
  );
  const isOwnPost = Boolean(
    currentUserId && post && post.user_id === currentUserId,
  );

  const authorName = useMemo(() => {
    if (!post) return "Thành viên GreenPlus";
    if (post.author_name?.trim()) return post.author_name.trim();
    if (post.user_id === currentUserId && currentUserId) return currentUserName;
    return "Thành viên GreenPlus";
  }, [post, currentUserId, currentUserName]);

  const authorAvatar = useMemo(() => {
    if (!post) return "";
    if (post.author_avatar?.trim()) return post.author_avatar.trim();
    if (post.user_id === currentUserId && currentUserId)
      return currentUserAvatar;
    return "";
  }, [post, currentUserId, currentUserAvatar]);

  const cleanContent = useMemo(
    () => (post ? splitPhotoCredits(post.content || "").body.trim() : ""),
    [post],
  );

  const visibleComments = useMemo(
    () =>
      interactions
        .filter((item) => item.type === "comment" && item.status !== "deleted")
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [interactions],
  );

  const likeCount = useMemo(
    () => interactions.filter((item) => item.type === "like").length,
    [interactions],
  );
  const bookmarkCount = useMemo(
    () => interactions.filter((item) => item.type === "bookmark").length,
    [interactions],
  );
  const liked = useMemo(
    () =>
      Boolean(
        currentUserId &&
        interactions.some(
          (item) => item.type === "like" && item.user_id === currentUserId,
        ),
      ),
    [currentUserId, interactions],
  );
  const bookmarked = useMemo(
    () =>
      Boolean(
        currentUserId &&
        interactions.some(
          (item) => item.type === "bookmark" && item.user_id === currentUserId,
        ),
      ),
    [currentUserId, interactions],
  );

  const fetchInteractions = useCallback(
    async (signal?: AbortSignal) => {
      if (!postId) return;
      const response = await fetch(
        `/api/community/posts/interactions?postId=${encodeURIComponent(postId)}`,
        { signal, cache: "no-store" },
      );
      const data = (await response.json()) as {
        items?: CommunityPostInteractionItem[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Không thể tải tương tác.");
      }
      setInteractions(Array.isArray(data.items) ? data.items : []);
    },
    [postId],
  );

  useEffect(() => {
    const controller = new AbortController();

    const loadPost = async () => {
      if (!postId) {
        setError("Thiếu mã bài viết.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/community/posts?scope=all", {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = (await response.json()) as
          CommunityPostItem[] | { error?: string };

        if (!response.ok || !Array.isArray(data)) {
          throw new Error(
            !Array.isArray(data) && data?.error
              ? data.error
              : "Không thể tải bài viết.",
          );
        }

        if (controller.signal.aborted) return;
        setAllPosts(data);
        const found = data.find((item) => item.post_id === postId);
        if (found && Array.isArray(found.interactions)) {
          setInteractions(found.interactions);
        } else {
          await fetchInteractions(controller.signal);
        }
      } catch (requestError) {
        if (controller.signal.aborted) return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Đã xảy ra lỗi khi tải bài viết.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadPost();
    return () => controller.abort();
  }, [postId, fetchInteractions]);

  useEffect(() => {
    setActiveMediaIndex(0);
    setNewComment("");
    setEditingCommentId(null);
    setEditingCommentValue("");
  }, [postId]);

  // Match the home hero's pace, restarting the delay after manual navigation.
  useEffect(() => {
    if (
      !hasMedia ||
      mediaItems.length < 2 ||
      !post ||
      isVideoUrl(mediaItems[activeMediaIndex] ?? "", post.media_type)
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      if (document.hidden || touchStartRef.current) return;
      setActiveMediaIndex((index) => (index + 1) % mediaItems.length);
    }, 5500);

    return () => window.clearInterval(timer);
  }, [activeMediaIndex, hasMedia, mediaItems, post]);

  const promptLogin = (action: string) => {
    showToast({
      tone: "error",
      title: "Cần đăng nhập",
      description: `Vui lòng đăng nhập để ${action}.`,
      actionLabel: "Đăng nhập",
      actionHref: "/login",
    });
  };

  const handleToggleLike = async () => {
    if (!post) return;
    if (!currentUserId) {
      promptLogin("thả tim bài viết");
      return;
    }
    if (interactionBusy) return;

    setInteractionBusy(true);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: liked ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.post_id,
          userId: currentUserId,
          type: "like",
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể cập nhật lượt thích.");
      }
      await fetchInteractions();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Thao tác thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setInteractionBusy(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!post) return;
    if (!currentUserId) {
      promptLogin("lưu bài viết");
      return;
    }
    if (interactionBusy) return;

    setInteractionBusy(true);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: bookmarked ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.post_id,
          userId: currentUserId,
          type: "bookmark",
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể cập nhật trạng thái lưu.");
      }
      await fetchInteractions();
      showToast({
        tone: "success",
        title: bookmarked ? "Đã bỏ lưu bài viết" : "Đã lưu bài viết",
        description: bookmarked
          ? "Đã gỡ khỏi danh sách Đã lưu."
          : "Đã thêm vào danh sách Đã lưu trên Green Creator.",
      });
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể lưu bài viết",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setInteractionBusy(false);
    }
  };

  const handleShare = async () => {
    if (!post) return;
    const shareUrl = `${window.location.origin}/green-creators/${encodeURIComponent(post.post_id)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: post.title,
          text: `${post.title} — ${authorName}`,
          url: shareUrl,
        });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        showToast({
          tone: "success",
          title: "Đã sao chép liên kết",
          description: "Bạn có thể chia sẻ ngay bài viết này với bạn bè!",
        });
      }
    } catch {
      // Cancelled
    }
  };

  const handleAddComment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!post) return;
    if (!currentUserId) {
      promptLogin("gửi bình luận");
      return;
    }
    const trimmed = newComment.trim();
    if (!trimmed || interactionBusy) return;

    setInteractionBusy(true);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.post_id,
          userId: currentUserId,
          type: "comment",
          comment: trimmed,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể gửi bình luận.");
      }
      setNewComment("");
      await fetchInteractions();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể gửi bình luận",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setInteractionBusy(false);
    }
  };

  const handleSaveCommentEdit = async (
    comment: CommunityPostInteractionItem,
  ) => {
    const trimmed = editingCommentValue.trim();
    if (!currentUserId || !trimmed || interactionBusy) return;

    setInteractionBusy(true);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interactionId: comment.interaction_id,
          userId: currentUserId,
          comment: trimmed,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể sửa bình luận.");
      }
      setEditingCommentId(null);
      setEditingCommentValue("");
      await fetchInteractions();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể sửa bình luận",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setInteractionBusy(false);
    }
  };

  const handleDeleteComment = async (comment: CommunityPostInteractionItem) => {
    if (!currentUserId || interactionBusy) return;
    setInteractionBusy(true);
    try {
      const response = await fetch("/api/community/posts/interactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          interactionId: comment.interaction_id,
          userId: currentUserId,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể xóa bình luận.");
      }
      if (editingCommentId === comment.interaction_id) {
        setEditingCommentId(null);
        setEditingCommentValue("");
      }
      await fetchInteractions();
    } catch (err) {
      showToast({
        tone: "error",
        title: "Không thể xóa bình luận",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setInteractionBusy(false);
    }
  };

  const handleSavePostEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!post || !currentUserId) return;
    const trimmedContent = editContent.trim();
    const trimmedTitle = editTitle.trim();
    if (!trimmedContent) return;

    setPostMutationBusy(true);
    try {
      const response = await fetch("/api/community/posts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: currentUserId,
          postId: post.post_id,
          title: trimmedTitle || post.title,
          content: trimmedContent,
          type: post.type,
          mediaType: post.media_type,
          mediaUrls: mediaItems,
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
          item.post_id === post.post_id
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
      setEditModalOpen(false);
      showToast({
        tone: "success",
        title: "Đã cập nhật bài viết",
        description: "Thay đổi của bạn đã được lưu lại.",
      });
    } catch (err) {
      showToast({
        tone: "error",
        title: "Cập nhật thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPostMutationBusy(false);
    }
  };

  const handleDeletePost = async () => {
    if (!post || !currentUserId) return;
    setPostMutationBusy(true);
    try {
      const response = await fetch("/api/community/posts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: currentUserId,
          postId: post.post_id,
        }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể xóa bài viết.");
      }
      setDeleteModalOpen(false);
      showToast({
        tone: "success",
        title: "Đã xóa bài viết",
        description: "Bài viết đã được gỡ khỏi Green Creator.",
      });
      router.push("/green-creators");
    } catch (err) {
      showToast({
        tone: "error",
        title: "Xóa thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPostMutationBusy(false);
    }
  };

  const getCommenterName = (item: CommunityPostInteractionItem) => {
    if (item.author_name?.trim()) return item.author_name.trim();
    if (item.user_id === currentUserId && currentUserId) return currentUserName;
    return "Thành viên GreenPlus";
  };

  const getCommenterAvatar = (item: CommunityPostInteractionItem) => {
    if (item.author_avatar?.trim()) return item.author_avatar.trim();
    if (item.user_id === currentUserId && currentUserId)
      return currentUserAvatar;
    return "";
  };

  const statusBadge = post ? getStatusBadge(post.status) : null;

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <StorefrontPageHeader
          title="Chi tiết bài viết"
          description="Khám phá công thức và thảo luận cùng cộng đồng GreenPlus."
          backHref="/green-creators"
          backLabel="Quay lại Green Creator"
        />

        <main className={styles.main}>
          {loading ? (
            <div className={styles.skeletonShell} aria-busy="true">
              <div className={styles.skeletonMedia} />
              <div className={styles.skeletonPanel}>
                <div className={styles.skeletonLine} />
                <div
                  className={`${styles.skeletonLine} ${styles.skeletonMid}`}
                />
                <div
                  className={`${styles.skeletonLine} ${styles.skeletonShort}`}
                />
              </div>
            </div>
          ) : error ? (
            <div className={styles.stateBox} role="alert">
              <p className={styles.errorText}>{error}</p>
              <Link href="/green-creators" className={styles.backBtn}>
                Quay lại bảng tin
              </Link>
            </div>
          ) : !post ? (
            <div className={styles.stateBox}>
              <h2>Không tìm thấy bài viết</h2>
              <p>Bài viết có thể đã bị xóa hoặc liên kết không còn hợp lệ.</p>
              <Link href="/green-creators" className={styles.backBtn}>
                Khám phá bài viết khác
              </Link>
            </div>
          ) : (
            <>
              <article
                className={`${styles.detailCard}${hasMedia ? ` ${styles.detailCardSplit}` : ""}`}
              >
                {/* Left Visual Media Column (when post has photos/video) */}
                {hasMedia ? (
                  <div className={styles.mediaColumn}>
                    <div
                      className={styles.mediaStage}
                      onTouchStart={(event) => {
                        const touch = event.touches[0];
                        touchStartRef.current =
                          event.touches.length === 1 &&
                          touch &&
                          !(event.target instanceof HTMLVideoElement)
                            ? { x: touch.clientX, y: touch.clientY }
                            : null;
                      }}
                      onTouchCancel={() => {
                        touchStartRef.current = null;
                      }}
                      onTouchEnd={(event) => {
                        const start = touchStartRef.current;
                        touchStartRef.current = null;
                        const touch = event.changedTouches[0];
                        if (!start || !touch || mediaItems.length <= 1) return;
                        const deltaX = touch.clientX - start.x;
                        if (
                          Math.abs(deltaX) < 40 ||
                          Math.abs(deltaX) <= Math.abs(touch.clientY - start.y)
                        )
                          return;
                        setActiveMediaIndex((prev) =>
                          deltaX < 0
                            ? prev + 1 >= mediaItems.length
                              ? 0
                              : prev + 1
                            : prev === 0
                              ? mediaItems.length - 1
                              : prev - 1,
                        );
                      }}
                    >
                      <div className={styles.mediaViewport}>
                        <div
                          className={styles.mediaTrack}
                          style={{
                            transform: `translateX(-${activeMediaIndex * 100}%)`,
                          }}
                        >
                          {mediaItems.map((mediaUrl, index) => {
                            const video = isVideoUrl(mediaUrl, post.media_type);
                            return (
                              <div
                                key={`${post.post_id}-media-${index}`}
                                className={styles.mediaSlide}
                              >
                                {video ? (
                                  <video
                                    src={mediaUrl}
                                    controls
                                    playsInline
                                    preload="metadata"
                                    className={styles.mediaVideo}
                                  />
                                ) : (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={mediaUrl}
                                    alt={`${post.title} (${index + 1})`}
                                    className={styles.mediaImage}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {mediaItems.length > 1 ? (
                        <>
                          <span className={styles.mediaCounter}>
                            {activeMediaIndex + 1}/{mediaItems.length}
                          </span>
                          <button
                            type="button"
                            className={`${styles.navArrow} ${styles.navArrowLeft}`}
                            aria-label="Ảnh trước"
                            onClick={() =>
                              setActiveMediaIndex((prev) =>
                                prev === 0 ? mediaItems.length - 1 : prev - 1,
                              )
                            }
                          >
                            <ChevronLeft size={18} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={`${styles.navArrow} ${styles.navArrowRight}`}
                            aria-label="Ảnh tiếp theo"
                            onClick={() =>
                              setActiveMediaIndex((prev) =>
                                prev + 1 >= mediaItems.length ? 0 : prev + 1,
                              )
                            }
                          >
                            <ChevronRight size={18} aria-hidden="true" />
                          </button>
                          <div className={styles.mediaDots} aria-hidden="true">
                            {mediaItems.map((_, idx) => (
                              <span
                                key={`dot-${idx}`}
                                className={`${styles.mediaDot}${idx === activeMediaIndex ? ` ${styles.mediaDotActive}` : ""}`}
                              />
                            ))}
                          </div>
                        </>
                      ) : null}
                    </div>

                    {/* Clickable Thumbnail Strip (Instagram / Xiaohongshu polish) */}
                    {mediaItems.length > 1 ? (
                      <div
                        className={styles.thumbStrip}
                        role="tablist"
                        aria-label="Chọn ảnh bài viết"
                      >
                        {mediaItems.map((url, idx) => (
                          <button
                            key={`thumb-${idx}`}
                            type="button"
                            role="tab"
                            aria-selected={idx === activeMediaIndex}
                            className={`${styles.thumbBtn}${idx === activeMediaIndex ? ` ${styles.thumbBtnActive}` : ""}`}
                            onClick={() => setActiveMediaIndex(idx)}
                          >
                            {isVideoUrl(url, post.media_type) ? (
                              <span className={styles.thumbVideoIcon}>
                                <Film size={16} aria-hidden="true" />
                              </span>
                            ) : (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={url} alt={`Ảnh ${idx + 1}`} />
                            )}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Right Editorial Story & Community Comments Column */}
                <div className={styles.storyColumn}>
                  {/* Author Header + Status + Owner Controls */}
                  <header className={styles.storyHeader}>
                    <div className={styles.authorBlock}>
                      <div className={styles.avatar}>
                        {authorAvatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={authorAvatar} alt={authorName} />
                        ) : (
                          <span>{getInitials(authorName)}</span>
                        )}
                      </div>
                      <div className={styles.authorMeta}>
                        <strong>{authorName}</strong>
                        <span>
                          {formatDateTimeVi(post.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className={styles.headerBadges}>
                      {statusBadge &&
                      (post.status !== "approved" || isOwnPost) ? (
                        <span
                          className={`${styles.statusPill} ${
                            statusBadge.tone === "approved"
                              ? styles.statusApproved
                              : statusBadge.tone === "rejected"
                                ? styles.statusRejected
                                : styles.statusPending
                          }`}
                        >
                          {statusBadge.label}
                        </span>
                      ) : null}

                      {isOwnPost ? (
                        <div className={styles.ownerActions}>
                          <button
                            type="button"
                            className={styles.ownerIconBtn}
                            aria-label="Chỉnh sửa bài viết"
                            title="Chỉnh sửa bài viết"
                            onClick={() => {
                              setEditTitle(post.title);
                              setEditContent(cleanContent);
                              setEditModalOpen(true);
                            }}
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className={`${styles.ownerIconBtn} ${styles.ownerDangerBtn}`}
                            aria-label="Xóa bài viết"
                            title="Xóa bài viết"
                            onClick={() => setDeleteModalOpen(true)}
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </header>

                  {/* Story Content (rendered cleanly ONCE — zero duplication!) */}
                  <div className={styles.storyBody}>
                    <h1 className={styles.postTitle}>
                      {post.title?.trim() || "Bài viết cộng đồng"}
                    </h1>

                    <p className={styles.postBodyText}>
                      {cleanContent || "Không có nội dung mô tả."}
                    </p>
                  </div>

                  {/* Interactive Action Bar */}
                  <div className={styles.actionRow}>
                    <div className={styles.actionGroup}>
                      <button
                        type="button"
                        className={`${styles.actionBtn}${liked ? ` ${styles.actionLiked}` : ""}`}
                        onClick={() => void handleToggleLike()}
                        disabled={interactionBusy}
                        aria-label="Thích bài viết"
                      >
                        <Heart
                          size={18}
                          fill={liked ? "currentColor" : "none"}
                          aria-hidden="true"
                        />
                        <span>{likeCount} thích</span>
                      </button>

                      <span className={styles.commentCountBadge}>
                        <MessageCircle size={17} aria-hidden="true" />
                        <span>{visibleComments.length} bình luận</span>
                      </span>

                      <button
                        type="button"
                        className={styles.actionBtn}
                        onClick={() => void handleShare()}
                        aria-label="Chia sẻ bài viết"
                      >
                        <Share2 size={17} aria-hidden="true" />
                        <span>Chia sẻ</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      className={`${styles.actionBtn}${bookmarked ? ` ${styles.actionSaved}` : ""}`}
                      onClick={() => void handleToggleBookmark()}
                      disabled={interactionBusy}
                      aria-label="Lưu bài viết"
                    >
                      <Bookmark
                        size={18}
                        fill={bookmarked ? "currentColor" : "none"}
                        aria-hidden="true"
                      />
                      <span>{bookmarkCount > 0 ? bookmarkCount : "Lưu"}</span>
                    </button>
                  </div>

                  {/* Comments Thread */}
                  <section
                    id="post-comments"
                    className={styles.commentsSection}
                    aria-label="Bình luận"
                  >
                    <h2 className={styles.commentsTitle}>
                      Bình luận ({visibleComments.length})
                    </h2>

                    {visibleComments.length === 0 ? (
                      <p className={styles.emptyComments}>
                        Chưa có bình luận nào. Hãy là người đầu tiên chia sẻ cảm
                        nhận!
                      </p>
                    ) : (
                      <div className={styles.commentList}>
                        {visibleComments.map((comment) => {
                          const isOwnComment =
                            Boolean(currentUserId) &&
                            comment.user_id === currentUserId;
                          const isEditing =
                            editingCommentId === comment.interaction_id;
                          const commenterName = getCommenterName(comment);
                          const commenterAvatar = getCommenterAvatar(comment);

                          return (
                            <div
                              key={comment.interaction_id}
                              className={styles.commentItem}
                            >
                              <div className={styles.commentTop}>
                                <div className={styles.commentAuthor}>
                                  <div className={styles.commentAvatar}>
                                    {commenterAvatar ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={commenterAvatar}
                                        alt={commenterName}
                                      />
                                    ) : (
                                      <span>{getInitials(commenterName)}</span>
                                    )}
                                  </div>
                                  <div className={styles.commentAuthorMeta}>
                                    <strong>{commenterName}</strong>
                                    <span>
                                      {formatDateTimeVi(comment.created_at)}
                                      {comment.status === "edited"
                                        ? " · đã sửa"
                                        : ""}
                                    </span>
                                  </div>
                                </div>

                                {isOwnComment && !isEditing ? (
                                  <div className={styles.commentControls}>
                                    <button
                                      type="button"
                                      className={styles.commentLinkBtn}
                                      onClick={() => {
                                        setEditingCommentId(
                                          comment.interaction_id,
                                        );
                                        setEditingCommentValue(
                                          comment.comment ?? "",
                                        );
                                      }}
                                    >
                                      Sửa
                                    </button>
                                    <button
                                      type="button"
                                      className={`${styles.commentLinkBtn} ${styles.commentDeleteBtn}`}
                                      onClick={() =>
                                        void handleDeleteComment(comment)
                                      }
                                    >
                                      Xóa
                                    </button>
                                  </div>
                                ) : null}
                              </div>

                              {isEditing ? (
                                <div className={styles.commentEditBox}>
                                  <textarea
                                    rows={2}
                                    value={editingCommentValue}
                                    onChange={(event) =>
                                      setEditingCommentValue(event.target.value)
                                    }
                                    className={styles.commentEditTextarea}
                                  />
                                  <div className={styles.commentEditActions}>
                                    <button
                                      type="button"
                                      className={styles.smallCancelBtn}
                                      onClick={() => {
                                        setEditingCommentId(null);
                                        setEditingCommentValue("");
                                      }}
                                    >
                                      Hủy
                                    </button>
                                    <button
                                      type="button"
                                      className={styles.smallSaveBtn}
                                      disabled={
                                        !editingCommentValue.trim() ||
                                        interactionBusy
                                      }
                                      onClick={() =>
                                        void handleSaveCommentEdit(comment)
                                      }
                                    >
                                      Lưu
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <p className={styles.commentBody}>
                                  {comment.comment ?? ""}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <form
                      className={styles.composerRow}
                      onSubmit={(event) => void handleAddComment(event)}
                    >
                      <input
                        type="text"
                        className={styles.composerInput}
                        value={newComment}
                        onChange={(event) => setNewComment(event.target.value)}
                        placeholder={
                          currentUserId
                            ? "Viết bình luận của bạn…"
                            : "Đăng nhập để tham gia bình luận…"
                        }
                        disabled={interactionBusy}
                      />
                      <button
                        type="submit"
                        className={styles.composerSendBtn}
                        disabled={!newComment.trim() || interactionBusy}
                        aria-label="Gửi bình luận"
                      >
                        <Send size={16} aria-hidden="true" />
                      </button>
                    </form>
                  </section>
                </div>
              </article>

              {/* Related Stories Strip */}
              {relatedPosts.length > 0 ? (
                <section
                  className={styles.relatedSection}
                  aria-label="Bài viết liên quan khác"
                >
                  <div className={styles.relatedHead}>
                    <h2>Khám phá thêm từ Green Creator</h2>
                    <Link href="/green-creators" className={styles.relatedAll}>
                      <span>Xem tất cả</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                  <div className={styles.relatedGrid}>
                    {relatedPosts.map((rel) => {
                      const cover = getMediaItems(rel)[0] ?? "";
                      const relBody = splitPhotoCredits(
                        rel.content,
                      ).body.trim();
                      return (
                        <Link
                          key={rel.post_id}
                          href={`/green-creators/${rel.post_id}`}
                          className={styles.relatedCard}
                        >
                          {cover ? (
                            <div className={styles.relatedThumb}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={cover} alt={rel.title} />
                            </div>
                          ) : null}
                          <div className={styles.relatedCopy}>
                            <strong>{rel.title}</strong>
                            {relBody ? <p>{relBody}</p> : null}
                            <span>
                              {rel.author_name?.trim() ||
                                "Thành viên GreenPlus"}{" "}
                              · {formatDateShort(rel.created_at)}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </main>
      </div>

      {/* Mobile Sticky Xiaohongshu Comment & Interaction Bar (hidden on Desktop >= 768px) */}
      {!loading && post ? (
        <div
          ref={mobileComposerRef}
          className={styles.mobileStickyBar}
          role="region"
          aria-label="Bình luận và tương tác bài viết"
        >
          <form
            className={styles.mobileStickyCommentForm}
            onSubmit={(event) => void handleAddComment(event)}
          >
            <input
              type="text"
              className={styles.mobileStickyInput}
              value={newComment}
              onChange={(event) => setNewComment(event.target.value)}
              placeholder={
                currentUserId ? "Viết bình luận…" : "Đăng nhập để bình luận…"
              }
              disabled={interactionBusy}
              aria-label="Viết bình luận"
            />
            {newComment.trim() ? (
              <button
                type="submit"
                className={styles.mobileStickySendBtn}
                disabled={interactionBusy}
                aria-label="Gửi bình luận"
              >
                <Send size={15} aria-hidden="true" />
              </button>
            ) : null}
          </form>

          <div className={styles.mobileStickyActions}>
            <button
              type="button"
              className={`${styles.mobileStickyIconBtn}${liked ? ` ${styles.mobileStickyLiked}` : ""}`}
              disabled={interactionBusy}
              onClick={() => void handleToggleLike()}
              aria-label="Thích bài viết"
              aria-pressed={liked}
            >
              <Heart
                size={18}
                fill={liked ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {likeCount > 0 ? <span>{likeCount}</span> : null}
            </button>

            <button
              type="button"
              className={`${styles.mobileStickyIconBtn}${bookmarked ? ` ${styles.mobileStickySaved}` : ""}`}
              disabled={interactionBusy}
              onClick={() => void handleToggleBookmark()}
              aria-label="Lưu bài viết"
              aria-pressed={bookmarked}
            >
              <Bookmark
                size={18}
                fill={bookmarked ? "currentColor" : "none"}
                aria-hidden="true"
              />
              {bookmarkCount > 0 ? <span>{bookmarkCount}</span> : null}
            </button>

            <button
              type="button"
              className={styles.mobileStickyIconBtn}
              onClick={() =>
                document
                  .getElementById("post-comments")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              aria-label={`Xem ${visibleComments.length} bình luận`}
            >
              <MessageCircle size={18} aria-hidden="true" />
              {visibleComments.length > 0 ? (
                <span>{visibleComments.length}</span>
              ) : null}
            </button>
          </div>
        </div>
      ) : null}

      {/* Edit Post Modal */}
      {editModalOpen && post ? (
        <div
          className={styles.modalBackdrop}
          onClick={() => setEditModalOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Chỉnh sửa bài viết"
            className={styles.modalCard}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <h3>Chỉnh sửa bài viết</h3>
                <p>Toàn bộ ảnh và video hiện có sẽ được giữ nguyên.</p>
              </div>
              <button
                type="button"
                className={styles.modalCloseBtn}
                aria-label="Đóng"
                onClick={() => setEditModalOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <form
              className={styles.modalForm}
              onSubmit={(event) => void handleSavePostEdit(event)}
            >
              <label className={styles.modalField}>
                <div className={styles.modalLabelRow}>
                  <span>Tiêu đề</span>
                  <small>{editTitle.length}/200</small>
                </div>
                <input
                  type="text"
                  maxLength={200}
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  className={styles.modalInput}
                />
              </label>
              <label className={styles.modalField}>
                <div className={styles.modalLabelRow}>
                  <span>Nội dung *</span>
                  <small>{editContent.length}/1000</small>
                </div>
                <textarea
                  rows={5}
                  maxLength={1000}
                  required
                  value={editContent}
                  onChange={(event) => setEditContent(event.target.value)}
                  className={styles.modalTextarea}
                />
              </label>
              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.modalCancelBtn}
                  onClick={() => setEditModalOpen(false)}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className={styles.modalSaveBtn}
                  disabled={!editContent.trim() || postMutationBusy}
                >
                  {postMutationBusy ? "Đang lưu…" : "Lưu thay đổi"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {/* Delete Confirm Modal */}
      {deleteModalOpen && post ? (
        <div
          className={styles.modalBackdrop}
          onClick={() => setDeleteModalOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận xóa bài viết"
            className={`${styles.modalCard} ${styles.modalCardSmall}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <h3>Xóa bài viết này?</h3>
                <p>
                  Bài viết “{post.title}” sẽ bị xóa vĩnh viễn khỏi Green
                  Creator.
                </p>
              </div>
              <button
                type="button"
                className={styles.modalCloseBtn}
                aria-label="Đóng"
                onClick={() => setDeleteModalOpen(false)}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.modalCancelBtn}
                onClick={() => setDeleteModalOpen(false)}
              >
                Giữ lại
              </button>
              <button
                type="button"
                className={styles.modalDangerBtn}
                disabled={postMutationBusy}
                onClick={() => void handleDeletePost()}
              >
                {postMutationBusy ? "Đang xóa…" : "Xóa bài viết"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
