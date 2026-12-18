import { useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./Controls";

export default function ImagePreview({
  name,
  src,
  onClose,
  extra,
}: {
  extra?: React.ReactNode;
  name: string;
  src: string;
  onClose: () => void;
}) {
  const [actual, setActual] = useState(false);
  const [failed, setFailed] = useState(false);
  return createPortal(
    <Dialog title={name} onClose={onClose}>
      <div className="image-preview-toolbar">
        <button
          className="graph-button"
          aria-pressed={actual}
          disabled={failed}
          onClick={() => setActual(!actual)}
        >
          {actual ? "适应窗口" : "查看原始像素"}
        </button>
      </div>
      {extra}
      <div className="image-preview-body" data-actual={actual}>
        {failed ? (
          <p role="alert">图片暂时无法打开</p>
        ) : (
          <img
            src={src}
            alt={name}
            draggable={false}
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </Dialog>,
    document.querySelector(".app") ?? document.body,
  );
}
