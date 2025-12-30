"use client";

import { useState } from "react";
import { useSocket } from "@/hooks/useSocket";

export default function Agent() {
  const { startConversation, connected } = useSocket();

  return (
    <div>
      <button
        className={`bg-blue-500 text-white p-6 rounded-md ${
          connected ? "bg-red-500" : "bg-blue-500"
        }`}
        onClick={startConversation}
      >
        {connected ? "Disconnect" : "Connect"}
      </button>
    </div>
  );
}
