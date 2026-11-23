import { ImageResponse } from "next/og";

const socialSize = { width: 1200, height: 630 };
export function socialImage(title: string, label: string) {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 72,
        background: "#14271f",
        color: "#f5f5ef",
      }}
    >
      <div
        style={{
          display: "flex",
          fontSize: 32,
          fontWeight: 700,
          color: "#d8f360",
        }}
      >
        SHERP / AI
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 73,
          lineHeight: 1.03,
          fontWeight: 700,
          maxWidth: 970,
        }}
      >
        {title}
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 29,
          color: "#d8f360",
          borderTop: "1px solid #759383",
          paddingTop: 24,
        }}
      >
        {label}
      </div>
    </div>,
    socialSize,
  );
}
