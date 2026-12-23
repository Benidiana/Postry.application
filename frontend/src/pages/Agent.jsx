import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp, Check, Loader2, MessageSquare, ShieldCheck, Sparkles, SquarePen, X,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { useWorkspace } from "@/context/WorkspaceContext";

// Postry Agent — a familiar chat-app layout (conversations rail, centred
// thread, big rounded composer) with original Postry branding. Ember routes,
// Spark acts. Plan Assist turns via usage ledger, every write
// needs approval, approved actions create an internal draft only.
const SUGGESTIONS = [
  { title: "Draft a post", text: "Draft a post for my audience this week" },
  { title: "Plan my week", text: "Plan a week of posts for my brand" },
  { title: "Write a hook", text: "Write a hook for my next post" },
  { title: "Grow my page", text: "Give me 5 post ideas to grow my page this week" },
];


// Postry Agent figure — simple, innocent, original character, FLOATING
// as an overlay on TOP CENTRE of the chat column like Muse (Beni's
// screenshots, 23 Dec): the figure hovers over the top of the thread,
// animated, with a white pill tucked under its feet carrying the name
// "Postry Agent" and the status below it (Ready, Thinking…, Found it,
// Working on it…, Writing your reply…). Never beside the writing,
// never in the header/rail/message rows.
// Award-pass character, simple, innocent, original: layered plush
// shading, violet headphones,
// few colours (lavender, violet, ink, blush),
// SITTING with a little laptop in its lap, feet forward, paws on the
// keyboard. idle: bob, blink, wave, cursor blinks. thinking: eyes look
// around/up, head tilts, thought dots pop. discovery: "Found it!" happy
// dance, arms/paws up, sparkles, laptop stays put. working: groove
// bounce, paws pat the keyboard, screen lines fill, check pops. typing:
// eyes scan the reply, head nods, paws tap the keys in turn, screen
// lines and cursor animate, reply dots bounce.
const FIGURE_CSS = `
.pa-figure{display:inline-block;flex:none;line-height:0;transition:width .45s cubic-bezier(.34,1.4,.64,1),height .45s cubic-bezier(.34,1.4,.64,1)}
.pa-figure svg{overflow:visible;transition:width .45s cubic-bezier(.34,1.4,.64,1),height .45s cubic-bezier(.34,1.4,.64,1)}
.pa-figure svg *{transform-box:view-box}
.pa-shadow{transform-origin:80px 134px;animation:pa-shadow 3.8s ease-in-out infinite}
.pa-float{animation:pa-float 3.8s ease-in-out infinite}
.pa-body{transform-origin:80px 126px;animation:pa-breathe 3.8s ease-in-out infinite}
.pa-head{transform-origin:80px 62px;animation:pa-head-idle 3.8s ease-in-out infinite}
.pa-laptop{transform-origin:80px 128px;animation:pa-laptop-idle 3.8s ease-in-out infinite}
.pa-thinking .pa-body{animation:pa-ponder 3.4s cubic-bezier(.45,0,.25,1) infinite}
.pa-thinking .pa-head{animation:pa-head-think 3.4s cubic-bezier(.45,0,.25,1) infinite}
.pa-discovery .pa-float{animation:pa-jump 1.2s cubic-bezier(.34,1.56,.64,1) infinite}
.pa-discovery .pa-body{animation:pa-dance 1.2s cubic-bezier(.34,1.56,.64,1) infinite}
.pa-discovery .pa-shadow{animation:pa-shadow-dance 1.2s ease-in-out infinite}
.pa-working .pa-body{animation:pa-work-groove 1.15s cubic-bezier(.45,0,.25,1) infinite}
.pa-working .pa-head{animation:pa-head-work 1.15s ease-in-out infinite}
.pa-typing .pa-body{animation:pa-typing-groove 1.6s ease-in-out infinite}
.pa-typing .pa-head{animation:pa-head-type 1.6s ease-in-out infinite}
.pa-typing .pa-laptop{animation:pa-laptop-type .42s ease-in-out infinite alternate}
.pa-eyes{transform-origin:80px 58px;animation:pa-blink 4.6s ease-in-out infinite}
.pa-thinking .pa-eyes{animation:pa-look-around 3.4s cubic-bezier(.7,0,.2,1) infinite}
.pa-typing .pa-eyes{animation:pa-typing-scan 1.6s ease-in-out infinite}
.pa-working .pa-eyes{animation:pa-work-eyes 1.15s ease-in-out infinite}
.pa-eyes-happy{display:none}
.pa-discovery .pa-eyes{display:none}
.pa-discovery .pa-eyes-happy{display:block}
.pa-leaf{transform-origin:82px 16px;animation:pa-leaf 3.8s ease-in-out infinite}
.pa-thinking .pa-leaf{animation:pa-leaf-think 3.4s ease-in-out infinite}
.pa-discovery .pa-leaf{animation:pa-leaf-dance 1.2s ease-in-out infinite}
.pa-cup-l{transform-origin:34px 56px}.pa-cup-r{transform-origin:126px 56px}
.pa-typing .pa-cup-l,.pa-working .pa-cup-l{animation:pa-cup .84s ease-in-out infinite}
.pa-typing .pa-cup-r,.pa-working .pa-cup-r{animation:pa-cup .84s ease-in-out .42s infinite}
.pa-cheek{transform-origin:center}
.pa-discovery .pa-cheek{animation:pa-cheek-pulse 1.2s ease-in-out infinite}
.pa-paw-l{transform-origin:52px 124px}.pa-paw-r{transform-origin:108px 124px}
.pa-idle .pa-paw-r{animation:pa-wave 4.6s ease-in-out infinite}
.pa-thinking .pa-paw-r{animation:pa-chin 3.4s cubic-bezier(.45,0,.25,1) infinite}
.pa-thinking .pa-paw-l{animation:pa-key-tap 1.1s ease-in-out infinite alternate}
.pa-typing .pa-paw-l{animation:pa-type-l .84s cubic-bezier(.45,0,.25,1) infinite}
.pa-typing .pa-paw-r{animation:pa-type-r .84s cubic-bezier(.45,0,.25,1) infinite}
.pa-working .pa-paw-l{animation:pa-key-tap .46s ease-in-out infinite alternate}
.pa-working .pa-paw-r{animation:pa-key-tap .46s ease-in-out .23s infinite alternate}
.pa-discovery .pa-paw-l{animation:pa-paw-up-l .6s cubic-bezier(.34,1.56,.64,1) infinite alternate}
.pa-discovery .pa-paw-r{animation:pa-paw-up-r .6s cubic-bezier(.34,1.56,.64,1) infinite alternate}
.pa-foot-l{transform-origin:30px 130px}.pa-foot-r{transform-origin:130px 130px}
.pa-discovery .pa-foot-l{animation:pa-shuffle-l .6s ease-in-out infinite alternate}
.pa-discovery .pa-foot-r{animation:pa-shuffle-r .6s ease-in-out infinite alternate}
.pa-working .pa-foot-l{animation:pa-toe-tap 1.15s ease-in-out infinite}
.pa-typing .pa-foot-r{animation:pa-toe-tap 1.6s ease-in-out infinite}
.pa-mouth-think,.pa-mouth-work{display:none}
.pa-thinking .pa-mouth-idle,.pa-working .pa-mouth-idle,.pa-discovery .pa-mouth-idle,.pa-typing .pa-mouth-idle{display:none}
.pa-thinking .pa-mouth-think{display:block}
.pa-working .pa-mouth-work,.pa-discovery .pa-mouth-work,.pa-typing .pa-mouth-work{display:block}
.pa-thought,.pa-replydots,.pa-check,.pa-sparkles{opacity:0;transition:opacity .3s ease,transform .3s cubic-bezier(.34,1.56,.64,1)}
.pa-thinking .pa-thought{opacity:1}
.pa-typing .pa-replydots{opacity:1;animation:pa-bubble-wiggle 1.6s ease-in-out infinite;transform-origin:138px 24px}
.pa-working .pa-check{opacity:1;animation:pa-check-pop 1.15s cubic-bezier(.34,1.56,.64,1) infinite;transform-origin:139px 25px}
.pa-discovery .pa-sparkles{opacity:1}
.pa-working .pa-sparkles{opacity:.5}
.pa-sparkles path{transform-origin:center;animation:pa-sparkle 1.2s ease-in-out infinite}
.pa-sparkles .pa-s2{animation-delay:.2s}.pa-sparkles .pa-s3{animation-delay:.4s}.pa-sparkles .pa-s4{animation-delay:.6s}
.pa-thought circle,.pa-replydots circle{animation:pa-dot 1.2s ease-in-out infinite}
.pa-thought .pa-t2,.pa-replydots .pa-d2{animation-delay:.18s}
.pa-thought .pa-t3,.pa-replydots .pa-d3{animation-delay:.36s}
.pa-status-dots span{animation:pa-dot 1.2s ease-in-out infinite;display:inline-block}
.pa-status-dots span:nth-child(2){animation-delay:.15s}
.pa-status-dots span:nth-child(3){animation-delay:.3s}
.pa-screen-line{transform-origin:60px 100px;opacity:.5}
.pa-typing .pa-screen-line,.pa-working .pa-screen-line{animation:pa-line-type 1.6s cubic-bezier(.45,0,.25,1) infinite}
.pa-screen-line.pa-l2{animation-delay:.28s!important}.pa-screen-line.pa-l3{animation-delay:.56s!important}
.pa-progress{transform-origin:58px 118px;transform:scaleX(.18)}
.pa-working .pa-progress,.pa-typing .pa-progress{animation:pa-progress-fill 1.6s ease-in-out infinite}
.pa-cursor{animation:pa-cursor-blink 1.1s steps(1) infinite}
.pa-typing .pa-cursor{animation-duration:.55s}
.pa-key{opacity:.45}
.pa-typing .pa-key,.pa-working .pa-key{animation:pa-key-flash .84s ease-in-out infinite}
.pa-key.pa-k2{animation-delay:.14s}.pa-key.pa-k3{animation-delay:.28s}.pa-key.pa-k4{animation-delay:.42s}
@keyframes pa-float{0%,100%{transform:translateY(0) rotate(-.6deg)}50%{transform:translateY(-4px) rotate(.6deg)}}
@keyframes pa-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.018,.985) translateY(1px)}}
@keyframes pa-head-idle{0%,100%{transform:rotate(-1.5deg)}50%{transform:rotate(1.5deg) translateY(-1px)}}
@keyframes pa-laptop-idle{0%,100%{transform:translateY(0) rotate(.4deg)}50%{transform:translateY(1.6px) rotate(-.4deg)}}
@keyframes pa-shadow{0%,100%{transform:scaleX(1);opacity:.13}50%{transform:scaleX(.9);opacity:.09}}
@keyframes pa-shadow-dance{0%,100%{transform:scaleX(.78);opacity:.07}35%{transform:scaleX(1.06);opacity:.14}60%{transform:scaleX(.8);opacity:.08}}
@keyframes pa-ponder{0%,18%,100%{transform:rotate(-3.5deg)}42%,62%{transform:rotate(3.5deg) translateY(-1px)}82%{transform:rotate(0deg) translateY(-2.5px) scale(1.01,.99)}}
@keyframes pa-head-think{0%,18%,100%{transform:rotate(-7deg) translateY(-1px)}42%,62%{transform:rotate(7deg)}82%{transform:rotate(0deg) translateY(-3px)}}
@keyframes pa-look-around{0%,16%{transform:translate(-5px,-4px)}30%,46%{transform:translate(5px,-4px)}60%,72%{transform:translate(5.5px,1px)}84%{transform:translate(0,-5px) scaleY(1)}90%{transform:translate(0,-5px) scaleY(.1)}96%,100%{transform:translate(-5px,-4px)}}
@keyframes pa-jump{0%,100%{transform:translateY(2px) scale(1.03,.96)}28%{transform:translateY(-13px) scale(.98,1.03)}52%{transform:translateY(2px) scale(1.04,.95)}76%{transform:translateY(-11px) scale(.98,1.03)}}
@keyframes pa-dance{0%,100%{transform:rotate(-6deg)}28%{transform:rotate(5deg)}52%{transform:rotate(7deg)}76%{transform:rotate(-5deg)}}
@keyframes pa-work-groove{0%,100%{transform:translateY(0) rotate(-2.4deg) scale(1.01,.99)}45%{transform:translateY(-5px) rotate(2.4deg) scale(.99,1.015)}72%{transform:translateY(-1px) rotate(0deg)}}
@keyframes pa-head-work{0%,100%{transform:rotate(2deg)}50%{transform:rotate(-2deg) translateY(-1.5px)}}
@keyframes pa-typing-groove{0%,100%{transform:rotate(-1.4deg)}50%{transform:rotate(1.4deg) translateY(1.2px)}}
@keyframes pa-head-type{0%,100%{transform:rotate(-1deg) translateY(1px)}50%{transform:rotate(1deg) translateY(2.4px)}}
@keyframes pa-laptop-type{from{transform:translateY(0)}to{transform:translateY(.9px) rotate(.25deg)}}
@keyframes pa-typing-scan{0%,100%{transform:translate(-4px,3.5px)}50%{transform:translate(4px,3.5px)}}
@keyframes pa-work-eyes{0%,100%{transform:translate(-2px,1.5px)}50%{transform:translate(2px,-1.5px)}}
@keyframes pa-blink{0%,91%,100%{transform:scaleY(1)}94.5%{transform:scaleY(.08)}97%{transform:scaleY(1)}}
@keyframes pa-leaf{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(9deg)}}
@keyframes pa-leaf-think{0%,100%{transform:rotate(-12deg)}50%{transform:rotate(14deg)}}
@keyframes pa-leaf-dance{0%,100%{transform:rotate(-20deg)}50%{transform:rotate(24deg)}}
@keyframes pa-cup{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
@keyframes pa-cheek-pulse{0%,100%{transform:scale(1);opacity:.7}50%{transform:scale(1.3);opacity:.95}}
@keyframes pa-wave{0%,62%,100%{transform:translate(0,0) rotate(0deg)}70%{transform:translate(10px,-34px) rotate(-24deg)}76%{transform:translate(13px,-37px) rotate(8deg)}82%{transform:translate(10px,-34px) rotate(-24deg)}90%{transform:translate(0,0) rotate(0deg)}}
@keyframes pa-chin{0%,14%,100%{transform:translate(0,0)}30%,78%{transform:translate(-13px,-43px) rotate(-14deg)}46%,62%{transform:translate(-13px,-40px) rotate(-8deg)}}
@keyframes pa-type-l{0%,100%{transform:translateY(0) rotate(0deg)}12%{transform:translateY(-4.5px) rotate(-6deg)}24%{transform:translateY(0)}36%{transform:translateY(-4px) rotate(-5deg)}48%,72%{transform:translateY(0)}84%{transform:translateY(-3.5px)}}
@keyframes pa-type-r{0%,24%,100%{transform:translateY(0) rotate(0deg)}36%{transform:translateY(-4.5px) rotate(6deg)}48%{transform:translateY(0)}60%{transform:translateY(-4px) rotate(5deg)}72%,88%{transform:translateY(0)}}
@keyframes pa-key-tap{from{transform:translateY(0) rotate(0deg)}to{transform:translateY(-4px) rotate(-6deg)}}
@keyframes pa-paw-up-l{from{transform:translate(-16px,-42px) rotate(-26deg)}to{transform:translate(-22px,-52px) rotate(-40deg)}}
@keyframes pa-paw-up-r{from{transform:translate(16px,-42px) rotate(26deg)}to{transform:translate(22px,-52px) rotate(40deg)}}
@keyframes pa-shuffle-l{from{transform:translateX(-3px) rotate(-8deg)}to{transform:translateX(3px) rotate(6deg)}}
@keyframes pa-shuffle-r{from{transform:translateX(3px) rotate(8deg)}to{transform:translateX(-3px) rotate(-6deg)}}
@keyframes pa-toe-tap{0%,100%{transform:rotate(0deg)}50%{transform:rotate(-9deg) translateY(-1.5px)}}
@keyframes pa-dot{0%,100%{transform:translateY(0);opacity:.45}50%{transform:translateY(-3.5px);opacity:1}}
@keyframes pa-sparkle{0%,100%{transform:scale(.4) rotate(0deg);opacity:.2}50%{transform:scale(1.25) rotate(28deg);opacity:1}}
@keyframes pa-check-pop{0%,100%{transform:scale(1) rotate(0deg)}45%{transform:scale(1.16) rotate(-5deg)}}
@keyframes pa-bubble-wiggle{0%,100%{transform:rotate(-2.5deg) translateY(0)}50%{transform:rotate(2.5deg) translateY(-2.5px)}}
@keyframes pa-line-type{0%{transform:scaleX(.15);opacity:.3}55%,100%{transform:scaleX(1);opacity:1}}
@keyframes pa-progress-fill{0%{transform:scaleX(.18)}70%,100%{transform:scaleX(1)}}
@keyframes pa-cursor-blink{0%,55%{opacity:1}56%,100%{opacity:0}}
@keyframes pa-key-flash{0%,100%{opacity:.4}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.pa-figure *,.pa-status-dots span{animation:none!important}.pa-cursor{opacity:1}}
`;

function AgentFigure({ state = "idle", size = 40, label }) {
  const mini = size < 44;
  const height = Math.round(size * 0.875);
  return (
    <span className={`pa-figure pa-${state}`} style={{ width: size, height }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      data-testid="agent-figure" data-state={state}>
      <svg viewBox="0 0 160 140" width={size} height={height} focusable="false">
        <ellipse className="pa-shadow" cx="80" cy="134" rx="42" ry="6" fill="#26204a" opacity="0.13" />
        <g className="pa-float">
          <g className="pa-body">
            <g className="pa-foot-l">
              <ellipse cx="30" cy="128" rx="15" ry="8" fill="#6e56cf" />
              <ellipse cx="27" cy="126" rx="6.5" ry="3.6" fill="#f3b8d3" />
            </g>
            <g className="pa-foot-r">
              <ellipse cx="130" cy="128" rx="15" ry="8" fill="#6e56cf" />
              <ellipse cx="133" cy="126" rx="6.5" ry="3.6" fill="#f3b8d3" />
            </g>
            <path d="M80 14 C112 14 131 40 131 74 C131 106 110 127 80 127 C50 127 29 106 29 74 C29 40 48 14 80 14 Z" fill="#e9e2ff" />
            <path d="M104 22 C121 34 131 52 131 74 C131 106 110 127 80 127 C96 112 106 94 106 68 C106 48 103 33 104 22 Z" fill="#d9cdf8" opacity="0.75" />
            <ellipse cx="58" cy="42" rx="17" ry="24" fill="#ffffff" opacity="0.42" transform="rotate(-18 58 42)" />
            <ellipse cx="80" cy="112" rx="27" ry="17" fill="#f6f1ff" />
            <path d="M38 82 C30 96 36 112 50 120 L58 108 C48 102 44 93 46 84 Z" fill="#c9bdf3" />
            <path d="M122 82 C130 96 124 112 110 120 L102 108 C112 102 116 93 114 84 Z" fill="#c9bdf3" />
            <g className="pa-head">
              <path className="pa-leaf" d="M80 16 C81 5 90 0 100 2 C99 12 91 18 82 19 Z" fill="#6e56cf" />
              <path d="M34 58 C34 30 54 15 80 15 C106 15 126 30 126 58" fill="none" stroke="#6e56cf" strokeWidth="7" strokeLinecap="round" />
              <g className="pa-cup-l">
                <rect x="24" y="46" width="17" height="27" rx="8.5" fill="#6e56cf" />
                <rect x="29" y="52" width="7" height="15" rx="3.5" fill="#f3b8d3" />
              </g>
              <g className="pa-cup-r">
                <rect x="119" y="46" width="17" height="27" rx="8.5" fill="#6e56cf" />
                <rect x="124" y="52" width="7" height="15" rx="3.5" fill="#f3b8d3" />
              </g>
              <g className="pa-eyes">
                <circle cx="63" cy="58" r="6.2" fill="#26204a" />
                <circle cx="97" cy="58" r="6.2" fill="#26204a" />
                <circle cx="65.2" cy="55.6" r="2" fill="#ffffff" />
                <circle cx="99.2" cy="55.6" r="2" fill="#ffffff" />
                <circle cx="61.4" cy="60.6" r="1" fill="#ffffff" opacity="0.85" />
                <circle cx="95.4" cy="60.6" r="1" fill="#ffffff" opacity="0.85" />
              </g>
              <g className="pa-eyes-happy" fill="none" stroke="#26204a" strokeWidth="3.6" strokeLinecap="round">
                <path d="M55 59 Q63 50 71 59" />
                <path d="M89 59 Q97 50 105 59" />
              </g>
              <ellipse className="pa-cheek" cx="49" cy="71" rx="7" ry="4.2" fill="#f3b8d3" opacity="0.72" />
              <ellipse className="pa-cheek" cx="111" cy="71" rx="7" ry="4.2" fill="#f3b8d3" opacity="0.72" />
              <path className="pa-mouth-idle" d="M72 72 Q80 78.5 88 72" fill="none" stroke="#26204a" strokeWidth="3" strokeLinecap="round" />
              <circle className="pa-mouth-think" cx="80" cy="75" r="3.4" fill="none" stroke="#26204a" strokeWidth="2.7" />
              <path className="pa-mouth-work" d="M71 71 Q80 81 89 71 Q80 75.5 71 71 Z" fill="#26204a" />
            </g>
          </g>
          <g className="pa-laptop" aria-hidden="true">
            <rect x="46" y="80" width="68" height="44" rx="7" fill="#26204a" />
            <rect x="51" y="85" width="58" height="34" rx="4" fill="#f7f5ff" />
            <circle cx="57" cy="90.5" r="1.8" fill="#f3b8d3" />
            <circle cx="63" cy="90.5" r="1.8" fill="#c9bdf3" />
            <circle cx="101" cy="97" r="6" fill="#6e56cf" />
            <text x="101" y="100.6" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#ffffff" fontFamily="inherit">P</text>
            <rect className="pa-screen-line" x="58" y="97" width="26" height="3.6" rx="1.8" fill="#6e56cf" />
            <rect className="pa-screen-line pa-l2" x="58" y="104" width="34" height="3.6" rx="1.8" fill="#c4b8ec" />
            <rect className="pa-screen-line pa-l3" x="58" y="111" width="18" height="3.6" rx="1.8" fill="#f3b8d3" />
            <rect className="pa-cursor" x="78.5" y="110.2" width="2.6" height="5.4" rx="1.3" fill="#26204a" />
            <rect x="58" y="117.5" width="44" height="2.6" rx="1.3" fill="#e3def5" />
            <rect className="pa-progress" x="58" y="117.5" width="44" height="2.6" rx="1.3" fill="#6e56cf" />
            <path d="M42 124 L118 124 L127 133 Q128.4 136 125 136 L35 136 Q31.6 136 33 133 Z" fill="#6e56cf" />
            <path d="M42 124 L118 124 L121.5 128.5 L38.5 128.5 Z" fill="#8b74e0" />
            <rect className="pa-key" x="56" y="126" width="7" height="2.4" rx="1.2" fill="#ffffff" />
            <rect className="pa-key pa-k2" x="67" y="126" width="7" height="2.4" rx="1.2" fill="#ffffff" />
            <rect className="pa-key pa-k3" x="78" y="126" width="7" height="2.4" rx="1.2" fill="#ffffff" />
            <rect className="pa-key pa-k4" x="89" y="126" width="7" height="2.4" rx="1.2" fill="#ffffff" />
            <rect x="68" y="130.5" width="24" height="2.8" rx="1.4" fill="#ffffff" opacity="0.75" />
          </g>
          <g className="pa-paw-l">
            <ellipse cx="50" cy="123" rx="10" ry="6" fill="#d9cdf8" />
            <path d="M44 120.5 v4 M50 119.5 v4.5 M56 120.5 v4" stroke="#a68fe0" strokeWidth="1.7" strokeLinecap="round" />
          </g>
          <g className="pa-paw-r">
            <ellipse cx="110" cy="123" rx="10" ry="6" fill="#d9cdf8" />
            <path d="M104 120.5 v4 M110 119.5 v4.5 M116 120.5 v4" stroke="#a68fe0" strokeWidth="1.7" strokeLinecap="round" />
          </g>
          {!mini && (
            <g className="pa-sparkles">
              <path d="M16 34 l2.8 7.2 7.2 2.8 -7.2 2.8 -2.8 7.2 -2.8 -7.2 -7.2 -2.8 7.2 -2.8 Z" fill="#6e56cf" />
              <path className="pa-s2" d="M142 52 l2.3 5.9 5.9 2.3 -5.9 2.3 -2.3 5.9 -2.3 -5.9 -5.9 -2.3 5.9 -2.3 Z" fill="#f3b8d3" />
              <path className="pa-s3" d="M132 8 l1.9 4.9 4.9 1.9 -4.9 1.9 -1.9 4.9 -1.9 -4.9 -4.9 -1.9 4.9 -1.9 Z" fill="#6e56cf" />
              <path className="pa-s4" d="M10 74 l1.8 4.6 4.6 1.8 -4.6 1.8 -1.8 4.6 -1.8 -4.6 -4.6 -1.8 4.6 -1.8 Z" fill="#f3b8d3" />
            </g>
          )}
          {!mini && (
            <g className="pa-thought" fill="#6e56cf">
              <circle cx="132" cy="38" r="3.6" />
              <circle className="pa-t2" cx="141" cy="27" r="4.8" />
              <circle className="pa-t3" cx="151" cy="15" r="6" />
            </g>
          )}
          {!mini && (
            <g className="pa-replydots">
              <rect x="122" y="8" width="36" height="23" rx="11.5" fill="#ffffff" stroke="#e3e4e7" />
              <circle cx="132.5" cy="19.5" r="3.1" fill="#6e56cf" />
              <circle className="pa-d2" cx="140" cy="19.5" r="3.1" fill="#6e56cf" />
              <circle className="pa-d3" cx="147.5" cy="19.5" r="3.1" fill="#6e56cf" />
            </g>
          )}
          {!mini && (
            <g className="pa-check">
              <circle cx="140" cy="20" r="13.5" fill="#ffffff" stroke="#e3e4e7" />
              <path d="M133.5 20.5 l4.5 4.5 l8 -9" fill="none" stroke="#6e56cf" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}

const PHASES = [
  { state: "thinking", label: "Thinking", ms: 2800 },
  { state: "discovery", label: "Found it", ms: 1500 },
  { state: "working", label: "Working on it", ms: 2800 },
  { state: "typing", label: "Writing your reply", ms: Infinity },
];

const eur = (n) => `€${Number(n || 0).toFixed(n && n < 0.01 ? 4 : 2)}`;
const modelLabel = (m) => (m?.includes("ember") ? "Ember" : "Spark");


// Safe mini-markdown: bold, headings, lists, quotes. No raw ** ever reaches the user.
const inline = (t) => t.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
  p.startsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>);
function Markdown({ text, onUse }) {
  const blocks = String(text || "").split(/\n{2,}/);
  return <div className="space-y-3 text-[15px] leading-7">{blocks.map((b, i) => {
    const lines = b.split("\n").filter(Boolean);
    if (lines.every((l) => l.startsWith("> "))) {
      const quote = lines.map((l) => l.slice(2)).join(" ");
      return (<div key={i} className="rounded-2xl border border-[#e3e4e7] bg-white p-4 shadow-[var(--postry-shadow)]">
        <p className="text-[15px] font-medium leading-relaxed">{inline(quote)}</p>
        {onUse && <button type="button" onClick={() => onUse(quote)} className="btn-ai mt-3">Turn into draft</button>}
      </div>);
    }
    if (lines.every((l) => /^[-*] /.test(l))) return <ul key={i} className="list-disc space-y-1 pl-5">{lines.map((l, j) => <li key={j}>{inline(l.replace(/^[-*] /, ""))}</li>)}</ul>;
    return <p key={i}>{lines.map((l, j) => <span key={j}>{inline(l.replace(/^#{1,3} /, ""))}{j < lines.length - 1 && <br />}</span>)}</p>;
  })}</div>;
}

export default function Agent() {
  const { canEdit } = useWorkspace();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [input, setInput] = useState(() => params.get("q") || "");
  const [turns, setTurns] = useState([]); // {role, text, model?, cost_eur?, approvals?}
  const [decided, setDecided] = useState({}); // actionId -> "approved" | "declined"
  const [chats, setChats] = useState([{ id: 1, title: "New task" }]);
  const [activeChat, setActiveChat] = useState(1);
  const [railOpen, setRailOpen] = useState(false);
  const [phase, setPhase] = useState(0);
  const bottomRef = useRef(null);

  const { data: budget } = useQuery({
    queryKey: ["muse-agent-budget"],
    queryFn: () => api.get("/muse-agent/budget").then((r) => r.data),
  });

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, phase]);


  useEffect(() => {
    api.get("/muse-agent/history").then((r) => {
      const items = (r.data || []).map((m) => ({ role: m.role, text: m.text, model: m.model, cost_eur: m.cost_eur }));
      if (items.length) setTurns(items);
    }).catch(() => {});
  }, []);

  const send = useMutation({
    mutationFn: (message) => api.post("/muse-agent/task", { message }).then((r) => r.data),
    onSuccess: (r) => {
      setTurns((t) => [...t, { role: "agent", text: r.reply, model: r.model, cost_eur: r.cost_eur, approvals: r.pending_approvals || [] }]);
      qc.invalidateQueries({ queryKey: ["muse-agent-budget"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const decide = useMutation({
    mutationFn: ({ id, approve }) => api.post(`/muse-agent/approve/${id}`, { approve }).then((r) => r.data),
    onSuccess: (r, { id }) => {
      setDecided((d) => ({ ...d, [id]: r.status }));
      toast.success(r.status === "approved" ? "Approved — saved in Postry Drafts/Calendar. Nothing published." : "Declined. It will not be retried.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  // While a task runs: thinking (looks around) -> discovery dance -> working -> typing.
  useEffect(() => {
    if (!send.isPending) { setPhase(0); return undefined; }
    setPhase(0);
    let at = 0;
    const timers = PHASES.slice(0, -1).map((ph, i) => {
      at += ph.ms;
      return setTimeout(() => setPhase(i + 1), at);
    });
    return () => timers.forEach(clearTimeout);
  }, [send.isPending]);

  const submit = (text) => {
    const message = (text ?? input).trim();
    if (!message || send.isPending) return;
    if (!turns.length) {
      setChats((c) => c.map((x) => (x.id === activeChat ? { ...x, title: message.slice(0, 42) } : x)));
    }
    setTurns((t) => [...t, { role: "user", text: message }]);
    setInput("");
    send.mutate(message);
  };

  const newTask = () => {
    const id = Date.now();
    setChats((c) => [{ id, title: "New task" }, ...c]);
    setActiveChat(id);
    setTurns([]);
    setDecided({});
    setInput("");
  };

  const pct = budget?.assist_turns_limit ? Math.min(100, (budget.assist_turns_used / budget.assist_turns_limit) * 100) : 0;

  return (
    <div className="flex h-full min-h-0 bg-[#fdfdfc] text-[#18181b]" data-testid="agent-page">
      <style>{FIGURE_CSS}</style>
      {/* Conversations rail */}
      <aside className={`${railOpen ? "flex" : "hidden"} w-[264px] shrink-0 flex-col border-r border-[#e3e4e7] bg-[#f6f6f8] px-3 py-4`} data-testid="agent-rail">
        <div className="flex items-center gap-2 px-2 pb-4">
          <span className="text-[15px] font-semibold tracking-tight">Postry Agent</span>
        </div>

        <button
          type="button"
          onClick={newTask}
          className="flex h-10 items-center justify-center gap-2 rounded-full bg-[#18181b] text-sm font-medium text-white transition hover:bg-[#2c2c30]"
          data-testid="agent-new-task"
        >
          <SquarePen className="h-4 w-4" /> New task
        </button>


        <div className="mt-6 px-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#a39e93]">Today</div>
        <nav className="mt-2 space-y-0.5 overflow-y-auto">
          {chats.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveChat(c.id)}
              className={`flex w-full items-center gap-2.5 truncate rounded-xl px-3 py-2.5 text-left text-sm transition ${
                c.id === activeChat ? "bg-white font-medium shadow-[0_1px_4px_rgba(28,25,23,0.08)]" : "text-[#52525b] hover:bg-white/70"
              }`}
            >
              <MessageSquare className="h-4 w-4 shrink-0 text-[#a39e93]" />
              <span className="truncate">{c.title}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto px-2 pt-4" data-testid="agent-budget">
          <div className="flex items-baseline justify-between text-xs text-[#71717a]">
            <span className="font-medium text-[#3f3f46]">Assist turns{budget?.on_trial ? " (trial)" : ""}</span>
            <span>{budget ? `${budget.assist_turns_used} / ${budget.assist_turns_limit ?? "∞"}` : "…"}</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#e7e4da]">
            <div className="h-full rounded-full bg-[#6e56cf] transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#a39e93]">
            {budget ? `${budget.plan_name || ""} plan · ${budget.ai_credits_used}/${budget.ai_credits_limit ?? "∞"} AI credits` : "Loading…"}
          </p>
        </div>
      </aside>

      {/* Chat column */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between px-5">
          <span className="flex items-center gap-2"><button type="button" aria-label="Toggle conversations" aria-expanded={railOpen} onClick={() => setRailOpen((v) => !v)} className="btn-ghost h-8 w-8 justify-center"><MessageSquare className="h-4 w-4" /></button><span className="px-1 py-1 text-[15px] font-semibold tracking-tight">Postry Agent</span></span>
          <span className="rounded-full border border-[#e3e4e7] bg-white px-3 py-1.5 text-xs font-medium text-[#52525b]" data-testid="agent-budget-chip">
            {budget ? `${budget.assist_turns_used} of ${budget.assist_turns_limit ?? "∞"} Assist turns · ${budget.ai_credits_used}/${budget.ai_credits_limit ?? "∞"} credits` : "Loading…"}
          </span>
        </header>

        {/* Figure floating overlay top centre, name/status pill under it —
            Muse placement concept, original Postry character. Hovers over
            the thread, never beside the writing, never blocks clicks. */}
        <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 flex-col items-center text-center"
          data-testid="agent-stage" aria-live="polite">
          <AgentFigure
            state={send.isPending ? PHASES[phase].state : "idle"}
            size={send.isPending || !turns.length ? 150 : 96}
            label={send.isPending ? `Postry Agent is ${PHASES[phase].label.toLowerCase()}` : "Postry Agent"}
          />
          <div className="-mt-1 flex min-w-[180px] max-w-[min(320px,80vw)] flex-col items-center rounded-[24px] border border-[#e3e4e7] bg-white px-6 pb-2.5 pt-2 shadow-[0_12px_32px_-12px_rgba(28,25,23,0.35)]"
            data-testid="agent-pill">
            <span className="text-[15px] font-semibold leading-tight tracking-tight text-[#18181b]">Postry Agent</span>
            <p className="min-h-[18px] max-w-full truncate text-[13px] leading-snug text-[#71717a]" data-testid="agent-status">
              {send.isPending ? (
                <>{PHASES[phase].label}<span className="pa-status-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></>
              ) : "Ready"}
            </p>
            {send.isPending && (
              <div className="mt-1.5 flex h-1.5 items-center gap-1.5" aria-hidden="true">
                {PHASES.map((ph, i) => (
                  <span key={ph.state} className={`h-1.5 rounded-full transition-all ${i === phase ? "w-7 bg-[#6e56cf]" : i < phase ? "w-3.5 bg-[#c4b8ec]" : "w-3.5 bg-[#e3e4e7]"}`} />
                ))}
              </div>
            )}
          </div>
        </div>

        {budget && !budget.configured && (
          <div className="mx-auto w-full max-w-[760px] px-5">
            <div className="rounded-2xl border border-[#e3e4e7] bg-[#faf8f5] px-4 py-3 text-sm text-[#52525b]" data-testid="agent-not-configured">
              Postry Agent isn’t switched on yet. Please try again later.
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="agent-thread">
          <div className="mx-auto w-full max-w-[760px] px-5 pb-6 pt-[196px]">
            {!turns.length && !send.isPending && (
              <div className="pt-4" data-testid="agent-empty">
                <div className="flex flex-col items-center text-center">
                  <h1 className="text-[32px] font-semibold leading-tight tracking-tight">What can I do for you?</h1>
                  <p className="mt-2 max-w-md text-[15px] leading-relaxed text-[#71717a]">
                    Give me a task. I plan and draft inside Postry — and ask before anything is created, sent or published.
                  </p>
                </div>
                <div className="mt-10 grid gap-3 sm:grid-cols-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s.title}
                      type="button"
                      onClick={() => submit(s.text)}
                      disabled={!canEdit}
                      className="rounded-2xl border border-[#e3e4e7] bg-white p-4 text-left transition hover:border-[#d8d2c4] hover:shadow-[0_6px_20px_-12px_rgba(28,25,23,0.25)] disabled:opacity-50"
                      data-testid="agent-suggestion"
                    >
                      <span className="flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="h-3.5 w-3.5 text-[#6e56cf]" /> {s.title}
                      </span>
                      <span className="mt-1 block text-sm leading-relaxed text-[#71717a]">{s.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-8">
              {turns.map((t, i) =>
                t.role === "user" ? (
                  <div key={i} className="flex justify-end">
                    <div className="max-w-[75%] whitespace-pre-wrap rounded-[22px] bg-[#f0efe8] px-5 py-3 text-[15px] leading-relaxed">
                      {t.text}
                    </div>
                  </div>
                ) : (
                  <div key={i}>
                    <div className="min-w-0">
                      <Markdown text={t.text} onUse={(q) => submit(`Turn this into a draft post: ${q}`)} />
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-[#6f6e69]"><Check className="h-3.5 w-3.5 text-[#6e56cf]" /> Read your brand voice{(t.approvals || []).length ? " · draft ready for approval" : ""}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#a39e93]">
                        <span className="rounded-full bg-[#f0f0f2] px-2.5 py-1 font-medium text-[#71717a]">{modelLabel(t.model)}</span>
                        <span className="rounded-full bg-[#f0f0f2] px-2.5 py-1 font-medium text-[#71717a]">{eur(t.cost_eur)} this task</span>
                      </div>

                      {(t.approvals || []).map((a) => (
                        <div
                          key={a.id}
                          className="mt-4 rounded-2xl border border-[#e7e4da] bg-white p-5 shadow-[0_10px_30px_-18px_rgba(28,25,23,0.35)]"
                          data-testid={`agent-approval-${a.id}`}
                        >
                          <div className="flex items-center gap-2 text-sm font-semibold">
                            <ShieldCheck className="h-4 w-4 text-[#6e56cf]" />
                            Approval needed
                            <span className="font-mono text-[11px] font-normal text-[#a39e93]">{a.tool}</span>
                          </div>
                          <p className="mt-1 text-sm text-[#71717a]">Approve and I save this in your Postry Drafts/Calendar. Nothing publishes.</p>
                          <div className="mt-3 whitespace-pre-wrap rounded-xl bg-[#faf8f5] p-4 text-[15px] leading-relaxed">
                            {a.args?.text || "Untitled draft"}
                          </div>
                          {decided[a.id] ? (
                            <p className="mt-4 flex items-center gap-1.5 text-sm font-medium text-[#3f6212]">
                              <Check className="h-4 w-4" />
                              {decided[a.id] === "approved" ? "Approved — saved in Drafts/Calendar. Nothing published." : "Declined — never retried."}
                            </p>
                          ) : (
                            <div className="mt-4 flex gap-2">
                              <button
                                type="button"
                                className="flex h-10 items-center gap-1.5 rounded-full bg-[#18181b] px-5 text-sm font-medium text-white transition hover:bg-[#2c2c30] disabled:opacity-50"
                                disabled={decide.isPending}
                                onClick={() => decide.mutate({ id: a.id, approve: true })}
                                data-testid={`agent-approve-${a.id}`}
                              >
                                {decide.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                                Approve
                              </button>
                              <button
                                type="button"
                                className="flex h-10 items-center gap-1.5 rounded-full border border-[#e7e4da] bg-white px-5 text-sm font-medium transition hover:bg-[#faf8f5] disabled:opacity-50"
                                disabled={decide.isPending}
                                onClick={() => decide.mutate({ id: a.id, approve: false })}
                                data-testid={`agent-decline-${a.id}`}
                              >
                                <X className="h-4 w-4" /> Decline
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ),
              )}

            </div>
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 px-5 pb-4">
          <form
            className="mx-auto w-full max-w-[760px]"
            onSubmit={(e) => { e.preventDefault(); submit(); }}
          >
            <div className="rounded-[28px] border border-[#e7e4da] bg-white p-3 shadow-[0_12px_36px_-16px_rgba(28,25,23,0.28)] transition focus-within:border-[#d8d2c4]">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
                rows={2}
                className="w-full resize-none bg-transparent px-2.5 pt-1 text-[15px] leading-relaxed outline-none placeholder:text-[#b6b0a2]"
                placeholder="Give Postry Agent a task…"
                disabled={!canEdit}
                data-testid="agent-input"
              />
              <div className="flex items-center gap-2 pt-1">
                <span className="ml-auto rounded-full bg-[#f0f0f2] px-3 py-1.5 text-xs font-medium text-[#71717a]">{modelLabel([...turns].reverse().find((t) => t.model)?.model)}</span>
                <button
                  type="submit"
                  aria-label="Send"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18181b] text-white transition hover:bg-[#2c2c30] disabled:bg-[#e7e4da] disabled:text-[#a39e93]"
                  disabled={!canEdit || send.isPending || !input.trim()}
                  data-testid="agent-send"
                >
                  {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" />}
                </button>
              </div>
            </div>
            <p className="mt-2.5 text-center text-[11px] text-[#b6b0a2]">
              Postry Agent can make mistakes. Writes need approval · nothing publishes without you.
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
