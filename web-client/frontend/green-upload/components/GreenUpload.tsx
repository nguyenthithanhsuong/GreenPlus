"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileText,
  ImagePlus,
  Loader2,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { useCartUiStore } from "@/lib/stores/cartUiStore";
import NavigationBar from "../../dashboard/components/NavigationBar";
import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import { splitPhotoCredits } from "../../shared/photo-credits";
import { useVisualViewportBottom } from "../../shared/useVisualViewportBottom";
import styles from "./GreenUpload.module.css";

const BACKEND_TEST_USER_STORAGE_KEY = "backend-testing-user-id";

type PostType = "blog" | "video" | "community";

type PostSummary = {
  post_id: string;
  user_id: string;
  title: string;
  content: string;
  type: PostType;
  status: "pending" | "approved" | "rejected";
  media_url?: string | null;
  media_urls?: string[];
  created_at: string;
};

type CreatedPostResult = {
  post_id: string;
  user_id: string;
  type: PostType;
  status: "pending" | "approved" | "rejected";
  created_at: string;
};

function toMediaTypeFromType(type: PostType): "JPG" | "MP4" {
  return type === "video" ? "MP4" : "JPG";
}

function getStatusBadge(status: PostSummary["status"]): {
  label: string;
  className: string;
} {
  if (status === "approved") {
    return { label: "Đã duyệt", className: styles.statusApproved };
  }
  if (status === "rejected") {
    return { label: "Từ chối", className: styles.statusRejected };
  }
  return { label: "Chờ duyệt", className: styles.statusPending };
}

function getPostTypeLabel(type: PostType): string {
  if (type === "video") return "Video";
  if (type === "blog") return "Bài viết có ảnh";
  return "Bài viết";
}

function formatPostDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getFileKey(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}`;
}

export default function GreenUpload() {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [filePreviewUrls, setFilePreviewUrls] = useState<string[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileActionsRef = useRef<HTMLDivElement>(null);
  useVisualViewportBottom(mobileActionsRef);
  const showToast = useCartUiStore((state) => state.showToast);

  const authUserId = useAuthStore((state) => state.user?.user_id ?? "");
  const activeUserId =
    authUserId ||
    (typeof window !== "undefined"
      ? (window.localStorage.getItem(BACKEND_TEST_USER_STORAGE_KEY)?.trim() ??
        "")
      : "");

  const loadMyPosts = useCallback(async () => {
    if (!activeUserId) {
      setLoadingPosts(false);
      return;
    }

    setLoadingPosts(true);
    try {
      const response = await fetch(
        `/api/community/posts?userId=${encodeURIComponent(activeUserId)}`,
      );
      const data = (await response.json()) as PostSummary[] | { error: string };

      if (!response.ok || !Array.isArray(data)) {
        const messageText =
          !Array.isArray(data) && "error" in data
            ? data.error
            : "Không thể tải danh sách bài viết của bạn.";
        throw new Error(messageText);
      }

      setPosts(data);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Không thể tải danh sách bài viết của bạn.",
      );
    } finally {
      setLoadingPosts(false);
    }
  }, [activeUserId]);

  useEffect(() => {
    void loadMyPosts();
  }, [loadMyPosts]);

  useEffect(() => {
    if (!files.length) {
      setFilePreviewUrls([]);
      return;
    }

    const previewUrls = files.map((file) => URL.createObjectURL(file));
    setFilePreviewUrls(previewUrls);

    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);

  const inferredType = useMemo<PostType>(() => {
    if (files.some((file) => file.type.startsWith("video/"))) {
      return "video";
    }
    if (files.some((file) => file.type.startsWith("image/"))) {
      return "blog";
    }
    return "community";
  }, [files]);

  const hasVideo = useMemo(
    () => files.some((file) => file.type.startsWith("video/")),
    [files],
  );

  const applyPickedFiles = (picked: File[], appendImages: boolean) => {
    if (!picked.length) return;

    const imageFiles = picked.filter((item) => item.type.startsWith("image/"));
    const videoFiles = picked.filter((item) => item.type.startsWith("video/"));
    const unknownCount = picked.length - imageFiles.length - videoFiles.length;

    if (unknownCount > 0) {
      setError("Chỉ hỗ trợ tệp ảnh hoặc video.");
      return;
    }

    if (videoFiles.length > 1) {
      setError("Mỗi bài viết chỉ hỗ trợ tối đa 1 video.");
      return;
    }

    if (videoFiles.length === 1 && imageFiles.length > 0) {
      setError("Không thể chọn ảnh và video trong cùng một bài viết.");
      return;
    }

    if (videoFiles.length === 1) {
      if (appendImages && files.some((f) => f.type.startsWith("image/"))) {
        setError("Vui lòng xóa ảnh đã chọn trước khi thêm video.");
        return;
      }
      setError(null);
      setFiles(videoFiles);
      return;
    }

    if (appendImages && files.length > 0 && !hasVideo) {
      const existingKeys = new Set(files.map(getFileKey));
      const merged = [
        ...files,
        ...imageFiles.filter((f) => !existingKeys.has(getFileKey(f))),
      ];
      setError(null);
      setFiles(merged);
      return;
    }

    setError(null);
    setFiles(imageFiles);
  };

  const onAttachmentChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    applyPickedFiles(picked, true);
    event.target.value = "";
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = Array.from(event.dataTransfer.files ?? []);
    applyPickedFiles(dropped, true);
  };

  const handleRemoveFile = (indexToRemove: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    setError(null);
  };

  const handleClearFiles = () => {
    setFiles([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setError(null);
  };

  const uploadAttachment = async (
    ownerUserId: string,
    postId: string,
    selectedFiles: File[],
  ): Promise<string[]> => {
    const formData = new FormData();
    formData.append("userId", ownerUserId);
    formData.append("postId", postId);
    selectedFiles.forEach((selectedFile) =>
      formData.append("files", selectedFile),
    );

    const response = await fetch("/api/community/posts/attachment", {
      method: "POST",
      body: formData,
    });

    const data = (await response.json()) as {
      mediaUrls?: string[];
      error?: string;
    };
    if (!response.ok || !Array.isArray(data.mediaUrls)) {
      throw new Error(data.error ?? "Tải ảnh hoặc video lên thất bại.");
    }

    return data.mediaUrls;
  };

  const submitPost = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!activeUserId) {
      setError("Vui lòng đăng nhập để đăng bài viết.");
      return;
    }

    if (!content.trim()) {
      setError("Vui lòng nhập nội dung bài viết trước khi gửi.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      const createResponse = await fetch("/api/community/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: activeUserId,
          title: title.trim(),
          content: content.trim(),
          type: inferredType,
          mediaType: toMediaTypeFromType(inferredType),
        }),
      });

      const createData = (await createResponse.json()) as
        CreatedPostResult | { error?: string };
      if (!createResponse.ok || !("post_id" in createData)) {
        const errorMessage =
          "error" in createData ? createData.error : undefined;
        throw new Error(errorMessage ?? "Đăng bài thất bại, vui lòng thử lại.");
      }

      if (files.length) {
        await uploadAttachment(activeUserId, createData.post_id, files);
      }

      setMessage(
        "Đã gửi bài viết thành công! Bài viết sẽ hiển thị trên Green Creator sau khi được duyệt.",
      );
      setTitle("");
      setContent("");
      setFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      await loadMyPosts();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Đã xảy ra lỗi khi gửi bài viết.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOwnPost = async (postId: string) => {
    if (!activeUserId || deletingPostId === postId) return;
    setDeletingPostId(postId);
    try {
      const response = await fetch("/api/community/posts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: activeUserId, postId }),
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        throw new Error(data.error || "Không thể xóa bài viết.");
      }
      setPosts((prev) => prev.filter((item) => item.post_id !== postId));
      showToast({
        tone: "success",
        title: "Đã xóa bài viết",
        description: "Bài viết đã được gỡ khỏi danh sách của bạn.",
      });
    } catch (err) {
      showToast({
        tone: "error",
        title: "Xóa bài viết thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeletingPostId(null);
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.shell}>
        <StorefrontPageHeader
          title="Đăng bài mới"
          description="Chia sẻ công thức và câu chuyện sống xanh cùng cộng đồng."
          backHref="/green-creators"
          backLabel="Quay lại Green Creator"
        />

        <main className={styles.main}>
          <form
            className={styles.composerCard}
            onSubmit={(e) => void submitPost(e)}
            noValidate
          >
            <div className={styles.composerGrid}>
              <div className={styles.textColumn}>
                <div className={styles.field}>
                  <div className={styles.fieldHeader}>
                    <label className={styles.label} htmlFor="post-title">
                      Tiêu đề bài viết
                      <span className={styles.optional}>(tùy chọn)</span>
                    </label>
                    {title.length > 0 ? (
                      <span className={styles.counter}>{title.length}/200</span>
                    ) : null}
                  </div>
                  <input
                    id="post-title"
                    className={styles.input}
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    maxLength={200}
                    placeholder="Ví dụ: Cách trộn salad bơ rau xanh giòn ngon cho bữa trưa"
                  />
                </div>

                <div className={styles.fieldGrow}>
                  <div className={styles.fieldHeader}>
                    <label className={styles.label} htmlFor="post-content">
                      Nội dung chia sẻ
                      <span className={styles.required} aria-hidden="true">
                        *
                      </span>
                    </label>
                    <span className={styles.counter}>
                      {content.length}/1000
                    </span>
                  </div>
                  <textarea
                    id="post-content"
                    className={styles.textarea}
                    value={content}
                    onChange={(event) => {
                      setContent(event.target.value);
                      if (error) setError(null);
                    }}
                    maxLength={1000}
                    placeholder="Chia sẻ công thức nấu ăn, mẹo chọn thực phẩm tươi ngon hoặc trải nghiệm sống xanh của bạn..."
                    required
                  />
                </div>
              </div>

              <div className={styles.mediaColumn}>
                <div className={styles.fieldHeader}>
                  <label className={styles.label} htmlFor="post-attachment">
                    Ảnh hoặc video minh họa
                    <span className={styles.optional}>(tùy chọn)</span>
                  </label>
                  {files.length > 0 ? (
                    <button
                      type="button"
                      className={styles.clearMediaBtn}
                      onClick={handleClearFiles}
                    >
                      Xóa tất cả
                    </button>
                  ) : null}
                </div>

                <input
                  ref={fileInputRef}
                  id="post-attachment"
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  className={styles.hiddenInput}
                  onChange={onAttachmentChange}
                />

                <div
                  className={styles.mediaPanel}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                >
                  {filePreviewUrls.length === 0 ? (
                    <div
                      role="button"
                      tabIndex={0}
                      className={`${styles.dropzone} ${
                        isDragging ? styles.dropzoneActive : ""
                      }`}
                      onClick={() => fileInputRef.current?.click()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                    >
                      <span className={styles.dropzoneIcon} aria-hidden="true">
                        <ImagePlus size={26} />
                      </span>
                      <p className={styles.dropzoneTitle}>
                        Thêm ảnh hoặc video
                      </p>
                      <p className={styles.dropzoneHint}>
                        Nhấn để chọn hoặc kéo thả vào khung này. Hỗ trợ nhiều
                        ảnh hoặc 1 video.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`${styles.previewGrid} ${
                          hasVideo ? styles.previewGridSingle : ""
                        }`}
                      >
                        {filePreviewUrls.map((url, index) => {
                          const currentFile = files[index];
                          if (!currentFile) return null;

                          return (
                            <div
                              key={`${getFileKey(currentFile)}-${index}`}
                              className={`${styles.previewTile} ${
                                hasVideo ? styles.previewTileVideo : ""
                              }`}
                            >
                              {currentFile.type.startsWith("image/") ? (
                                <img
                                  src={url}
                                  alt={`Xem trước ${currentFile.name}`}
                                  className={styles.previewImage}
                                />
                              ) : (
                                <video
                                  src={url}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className={styles.previewVideo}
                                />
                              )}
                              <button
                                type="button"
                                className={styles.removeFileBtn}
                                aria-label={`Xóa ${currentFile.name}`}
                                onClick={() => handleRemoveFile(index)}
                              >
                                <X size={15} aria-hidden="true" />
                              </button>
                            </div>
                          );
                        })}

                        {!hasVideo ? (
                          <button
                            type="button"
                            className={styles.addMoreTile}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Plus size={22} aria-hidden="true" />
                            <span>Thêm ảnh</span>
                          </button>
                        ) : null}
                      </div>

                      {hasVideo ? (
                        <button
                          type="button"
                          className={styles.replaceVideoBtn}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <ImagePlus size={15} aria-hidden="true" />
                          <span>Đổi video khác</span>
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </div>

            {error ? (
              <div
                role="alert"
                className={`${styles.alert} ${styles.alertError}`}
              >
                <AlertCircle
                  size={18}
                  className={styles.alertIcon}
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            ) : null}

            {message ? (
              <div
                role="status"
                className={`${styles.alert} ${styles.alertSuccess}`}
              >
                <CheckCircle2
                  size={18}
                  className={styles.alertIcon}
                  aria-hidden="true"
                />
                <span>{message}</span>
              </div>
            ) : null}

            <div className={styles.footerBar}>
              <p className={styles.reviewNote}>
                <Clock size={15} aria-hidden="true" />
                <span>
                  Bài viết sẽ hiển thị trên Green Creator sau khi được duyệt
                </span>
              </p>

              <div ref={mobileActionsRef} className={styles.actions}>
                <Link href="/green-creators" className={styles.cancelLink}>
                  Hủy
                </Link>
                <button
                  type="submit"
                  className={styles.submitBtn}
                  disabled={submitting || !content.trim()}
                >
                  {submitting ? (
                    <>
                      <Loader2
                        size={16}
                        className={styles.spin}
                        aria-hidden="true"
                      />
                      <span>Đang đăng...</span>
                    </>
                  ) : (
                    <>
                      <Send size={15} aria-hidden="true" />
                      <span>Đăng bài</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>

          <section
            className={styles.postsSection}
            aria-label="Bài viết đã gửi của bạn"
          >
            <div className={styles.sectionHeader}>
              <div className={styles.sectionTitleGroup}>
                <h2 className={styles.sectionTitle}>Bài viết của bạn</h2>
                {!loadingPosts ? (
                  <span className={styles.countPill}>{posts.length}</span>
                ) : null}
              </div>
            </div>

            {loadingPosts ? (
              <div className={styles.postGrid} aria-busy="true">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className={styles.skeletonCard}>
                    <div className={styles.skeletonLine} />
                    <div
                      className={`${styles.skeletonLine} ${styles.skeletonShort}`}
                    />
                  </div>
                ))}
              </div>
            ) : posts.length === 0 ? (
              <div className={styles.emptyBanner}>
                <FileText
                  size={20}
                  className={styles.emptyBannerIcon}
                  aria-hidden="true"
                />
                <span>
                  Bạn chưa gửi bài viết nào. Các bài viết sau khi gửi sẽ hiển
                  thị tại đây để bạn theo dõi trạng thái duyệt.
                </span>
              </div>
            ) : (
              <div className={styles.postGrid}>
                {posts.map((post) => {
                  const badge = getStatusBadge(post.status);
                  const cleanBody = splitPhotoCredits(post.content).body;
                  const createdLabel = formatPostDate(post.created_at);
                  const coverUrl =
                    (post.media_urls && post.media_urls[0]) ||
                    post.media_url ||
                    "";

                  return (
                    <article key={post.post_id} className={styles.postItem}>
                      {coverUrl && post.type !== "video" ? (
                        <Link
                          href={`/green-creators/${encodeURIComponent(post.post_id)}`}
                          className={styles.postThumbLink}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={coverUrl}
                            alt={post.title || "Ảnh bài viết"}
                            className={styles.postThumbImg}
                          />
                        </Link>
                      ) : (
                        <Link
                          href={`/green-creators/${encodeURIComponent(post.post_id)}`}
                          className={`${styles.postThumbLink} ${styles.postThumbFallback}`}
                          aria-label={`Xem ${post.title?.trim() || "bài viết"}`}
                        >
                          <FileText size={24} aria-hidden="true" />
                        </Link>
                      )}
                      <div className={styles.postItemTop}>
                        <h3 className={styles.postTitle}>
                          {post.title?.trim() || "Bài viết cộng đồng"}
                        </h3>
                        <span
                          className={`${styles.statusBadge} ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className={styles.postMeta}>
                        {getPostTypeLabel(post.type)}
                        {createdLabel ? ` · ${createdLabel}` : ""}
                      </p>
                      {cleanBody ? (
                        <p className={styles.postExcerpt}>{cleanBody}</p>
                      ) : null}
                      <div className={styles.postCardActions}>
                        <Link
                          href={`/green-creators/${encodeURIComponent(post.post_id)}`}
                          className={styles.postLink}
                        >
                          Xem chi tiết
                          <ArrowUpRight size={14} aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          className={styles.postDeleteBtn}
                          disabled={deletingPostId === post.post_id}
                          onClick={() => void handleDeleteOwnPost(post.post_id)}
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>
                            {deletingPostId === post.post_id
                              ? "Đang xóa…"
                              : "Xóa"}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>

        <NavigationBar />
      </div>
    </div>
  );
}
