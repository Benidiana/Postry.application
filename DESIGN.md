# Postry · Design Lounge

## Brief

- Their words: "Using the Design Lounge skill, build Smooth scroll with inertia (piece smooth-scroll-inertia) in my stack. Match its brief; restyle it onto my product's theme."
- Product: Postry, the social media workspace that writes like you. Features include Hook studio, Length desk, Post frame, Slot picker. Write, Plan, Ship. Trial Start for $1.
- Who: founders and operators who post weekly and hate blank composers.
- World: editorial paper, Instrument Serif voice, violet accent, calm multi-network craft.
- One thing: the page itself moves with weight while Postry's work drifts inside skewed frames.
- Ambition: campaign / craft page, not the full product app.
- Mode: Kit (Adopt Postry brand onto the piece).
- Stack: CRA React + CSS already in this repo.
- Hard limits: no scroll library; native scrollbar; reduced motion and coarse pointer get native scroll; nothing fixed inside the transformed wrapper.
- Done: `/story` ships the piece point (lerp 0.1, skew, parallax, footer word rise) with Postry facts and tokens.

Default set aside: not wrapping `/welcome`. That page has forms, sticky marketing chrome, and more than ~12 screens. The piece brief forbids those. Built a short visual page at `/story` instead.

## System sheet

```
Product: Postry
Who: founders who need posts in their voice every week
Decision: feel the craft of slow, weighted motion as the brand promise
First thing they see: hero "Writing that sounds like you."
Next action: Start for $1 or jump to Selected work
Theme: Adopted Postry paper/violet (not a Lounge catalogue theme id)
Pairing: Instrument Sans + Instrument Serif (product pairing)
Family: soft / pill CTAs, 16-24px frames
Density: air
Variance: 7
Motion: 8 (lead effect: smooth-scroll-inertia)
```

## Sources

- Smooth scroll with inertia · https://www.designlounge.live/demo/smooth-scroll-inertia · https://www.designlounge.live/p/smooth-scroll-inertia · role: motion · point: kept (hand lerp 0.1, skew from gap, art parallax, footer word rise, native scrollbar via spacer)

## Credit

Designed using [Design Lounge](https://www.designlounge.live).
