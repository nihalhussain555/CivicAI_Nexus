/* The assistant's own mark — the face it shows in the sidebar, the tour, its
   page header and the Copilot panels. It replaces lucide's Bot glyph, so it
   has to accept the props those call sites already pass: `size`, and on the
   tour `strokeWidth`. Unknown props are deliberately not spread onto the
   <img>, where React would warn about attributes it cannot apply. */
const AssistantMark = ({ size = 20, className = "", style }) => (
  <img
    src="/images/assistant-mark.png"
    alt=""
    width={size}
    height={size}
    className={className ? `ai-mark ${className}` : "ai-mark"}
    style={style}
  />
);

export default AssistantMark;
