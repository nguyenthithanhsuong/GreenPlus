"use client";

import StorefrontPageHeader from "../../shared/components/StorefrontPageHeader";
import {
  SCREEN_BACKGROUND_GRADIENT,
  SCREEN_CONTENT_PADDING_X,
  SCREEN_MAX_WIDTH_PX,
  SCREEN_SIDE_PADDING_PX,
} from "../../shared/screen.styles";

type ProfileSubPageProps = {
  title: string;
  description: string;
};

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: SCREEN_BACKGROUND_GRADIENT,
    padding: `0 ${SCREEN_SIDE_PADDING_PX}`,
  },
  container: {
    width: "100%",
    maxWidth: SCREEN_MAX_WIDTH_PX,
    minHeight: "100vh",
    background: "var(--gp-canvas)",
    color: "var(--gp-on-surface)",
    margin: "0 auto",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    fontFamily: "var(--gp-font-sans)",
  },
  main: {
    flex: 1,
    width: "100%",
    maxWidth: "760px",
    marginInline: "auto",
    padding: `20px ${SCREEN_CONTENT_PADDING_X} 120px`,
  },
  card: {
    borderRadius: "var(--gp-radius-card)",
    border: "1px solid var(--gp-outline)",
    background: "var(--gp-surface)",
    padding: "20px",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  desc: {
    margin: 0,
    color: "var(--gp-muted-text)",
    fontSize: "14px",
    lineHeight: "22px",
  },
};

export default function ProfileSubPage({
  title,
  description,
}: ProfileSubPageProps) {
  return (
    <div style={styles.page}>
      <div style={styles.container}>
        <StorefrontPageHeader
          title={title}
          backHref="/profile"
          backLabel="Quay lại hồ sơ"
        />

        <main style={styles.main}>
          <section style={styles.card}>
            <p style={styles.desc}>{description}</p>
          </section>
        </main>
      </div>
    </div>
  );
}
