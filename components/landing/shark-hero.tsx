"use client"

import { ArrowRight, Play } from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import localFont from "next/font/local"
import { useEffect, useRef, type CSSProperties } from "react"

import { buttonVariants } from "@/components/ui/button"
import shark from "@/public/assets/cect-shark.png"

import styles from "./shark-hero.module.css"

const pixel = localFont({
  src: "../../public/fonts/PressStart2P-Regular.ttf",
  display: "swap",
  variable: "--font-hero-pixel",
})

const display = localFont({
  src: "../../public/fonts/PixelifySans-Variable.ttf",
  display: "swap",
  variable: "--font-hero-display",
  weight: "400 700",
})

/** A self-contained introduction; the original public chat stays below it. */
export function SharkHero({ openHref }: { openHref: string }) {
  const sceneRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    const motion = window.matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)")
    const mascot = scene.querySelector("img")
    let frame = 0
    const reset = () => {
      cancelAnimationFrame(frame)
      scene.style.setProperty("--look-x", "0px")
      scene.style.setProperty("--look-y", "0px")
      scene.style.setProperty("--look-tilt", "0deg")
      scene.style.setProperty("--near-lift", "0px")
      delete scene.dataset.engaged
    }
    const move = (event: PointerEvent) => {
      if (!motion.matches) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const bounds = scene.getBoundingClientRect()
        const x = (event.clientX - bounds.left) / bounds.width - 0.5
        const y = (event.clientY - bounds.top) / bounds.height - 0.5
        const body = mascot?.getBoundingClientRect()
        const near = body ? Math.hypot(
          (event.clientX - body.left - body.width / 2) / (body.width / 2),
          (event.clientY - body.top - body.height / 2) / (body.height / 2),
        ) < 0.85 : false
        scene.style.setProperty("--look-x", `${x * 12}px`)
        scene.style.setProperty("--look-y", `${y * 8}px`)
        scene.style.setProperty("--look-tilt", near ? `${x * 0.6}deg` : "0deg")
        scene.style.setProperty("--near-lift", near ? "-2px" : "0px")
        scene.dataset.engaged = String(near)
      })
    }
    scene.addEventListener("pointermove", move)
    scene.addEventListener("pointerleave", reset)
    scene.addEventListener("pointercancel", reset)
    motion.addEventListener("change", reset)
    return () => {
      reset()
      scene.removeEventListener("pointermove", move)
      scene.removeEventListener("pointerleave", reset)
      scene.removeEventListener("pointercancel", reset)
      motion.removeEventListener("change", reset)
    }
  }, [])

  return (
    <section className={`${styles.hero} ${pixel.variable} ${display.variable}`} aria-labelledby="meet-cect-title">
      <div className={styles.inner}>
        <div className={styles.copy}>
          <p className={styles.eyebrow}>YOUR AI-POWERED CAMPUS COMPANION</p>
          <h1 id="meet-cect-title" className={styles.title}>
            <span>Meet{" "}</span>
            <span className={styles.blue}>CECT Agent.</span>
          </h1>
          <p className={styles.description}>Your campus shark assistant for tasks, updates, and student support.</p>
          <div className={styles.actions}>
            <Link href={openHref} className={buttonVariants({ className: styles.primary })}>
              Open CECT Agent <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="#demo" className={buttonVariants({ variant: "outline", className: styles.secondary })}>
              View Demo <Play aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div ref={sceneRef} className={styles.scene}>
          <div className={styles.atmosphere} aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} className={styles.pixel} style={{
                left: `${10 + (i * 17) % 82}%`,
                top: `${16 + (i * 29) % 70}%`,
                "--drift-duration": `${9 + i}s`,
                animationDelay: `${i * -2.3}s`,
              } as CSSProperties} />
            ))}
          </div>
          <div className={styles.stream} aria-hidden="true">
            {Array.from({ length: 44 }, (_, i) => (
              <span key={i} style={{
                "--i": i,
                "--start": `${8 + ((i * 17) % 36)}%`,
                "--length": `${46 + ((i * 13) % 35)}%`,
                "--duration": `${3 + (i % 5) * 0.7}s`,
              } as CSSProperties} />
            ))}
          </div>
          <div className={styles.parallax}>
            <p className={styles.bubble}>Ready to help,<br />CECT!<span className={styles.bubbleIndicator} aria-hidden="true" /></p>
            <div className={styles.swimmer}>
              {/* Pointer response, swimming, and parallax each own a transform layer. */}
              <div className={styles.reaction}>
                <Image
                  src={shark}
                  alt="A smiling baby blue shark with a white belly and big glossy eyes"
                  preload
                  sizes="(min-width: 1440px) 740px, (min-width: 1024px) 55vw, (min-width: 768px) 640px, 100vw"
                  className={styles.shark}
                />
                <div className={styles.sharkScan} style={{ maskImage: `url(${shark.src})` }} aria-hidden="true" />
              </div>
            </div>
          </div>
          <div className={styles.shadow} aria-hidden="true" />
        </div>
      </div>
    </section>
  )
}
