import { splitPhotoCredits } from "../photo-credits";
import styles from "../photo-credits.module.css";

export default function PhotoCredits({
  value,
}: {
  value: string | null | undefined;
}) {
  const { credits } = splitPhotoCredits(value);
  if (!credits.length) return null;
  return (
    <div
      className={styles.credits}
      onClick={(event) => event.stopPropagation()}
    >
      <span>Ảnh: </span>
      {credits.map((credit, index) => (
        <span key={`${credit.source ?? credit.label}-${index}`}>
          {index > 0 && <span> · </span>}
          {credit.source ? (
            <a href={credit.source} target="_blank" rel="noopener noreferrer">
              {credit.label}
            </a>
          ) : (
            credit.label
          )}
          {credit.license && (
            <>
              {" "}
              ·{" "}
              <a
                href={credit.license}
                target="_blank"
                rel="noopener noreferrer"
              >
                Giấy phép
              </a>
            </>
          )}
        </span>
      ))}
      <span> · Ảnh đã thu nhỏ.</span>
    </div>
  );
}
