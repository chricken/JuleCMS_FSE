'use strict';

// Frontend-Skript für statische Seiten (aus dem SSG-Cache oder Fallback).
// Slideshow, Akkordeon, Lightbox, Theme-Switcher – alles lightweight ohne Editor.

import {initLightbox} from '/assets/js/lightbox.js';
import {initVideoPlayers, observeVideoPlayers} from '/assets/js/videoplayer.js';

// ---------- Theme-Switcher ----------
// Liest gespeichertes Theme aus localStorage, setzt data-theme auf <html>
// und verdrahtet die Klicks auf die Theme-Buttons im Header.
const THEMES = ['day', 'night', 'hicontrast'];
const initThemeSwitcher = () => {
    let current = 'day';
    try { current = localStorage.getItem('juleTheme') || 'day'; } catch(e) {}
    if (!THEMES.includes(current)) current = 'day';
    document.documentElement.setAttribute('data-theme', current);

    document.querySelectorAll('.theme-switcher button[data-theme]').forEach(btn => {
        if (btn.dataset.theme === current) btn.classList.add('active');
        btn.addEventListener('click', () => {
            const t = btn.dataset.theme;
            document.documentElement.setAttribute('data-theme', t);
            try { localStorage.setItem('juleTheme', t); } catch(e) {}
            document.querySelectorAll('.theme-switcher button[data-theme]').forEach(b => {
                b.classList.toggle('active', b.dataset.theme === t);
            });
        });
    });
};

const initSlideshows = () => {
    document.querySelectorAll('.block-slideshow').forEach(slideshow => {
        const slides = slideshow.querySelectorAll('.slide');
        if (slides.length < 2) {
            slideshow.querySelector('.slide-prev')?.remove();
            slideshow.querySelector('.slide-next')?.remove();
            return;
        }
        let current = 0;
        const show = (i) => {
            slides[current].classList.remove('active');
            current = (i + slides.length) % slides.length;
            slides[current].classList.add('active');
        };
        const prev = slideshow.querySelector('.slide-prev');
        const next = slideshow.querySelector('.slide-next');
        prev?.addEventListener('click', () => show(current - 1));
        next?.addEventListener('click', () => show(current + 1));
        if (slideshow.dataset.autoplay === 'true') {
            const interval = parseInt(slideshow.dataset.interval) || 5000;
            setInterval(() => show(current + 1), interval);
        }
    });
};

const initAccordions = () => {
    document.querySelectorAll('.block-accordion .accordion-item-header').forEach(header => {
        header.addEventListener('click', () => {
            const item = header.closest('.accordion-item');
            item.classList.toggle('open');
        });
    });
};

const initNav = () => {
    document.querySelectorAll('.main-nav .nav-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const nav = btn.closest('.main-nav');
            const open = nav.classList.toggle('open');
            btn.setAttribute('aria-expanded', String(open));
        });
    });
    document.querySelectorAll('.main-nav a').forEach(a => {
        a.addEventListener('click', () => a.closest('.main-nav')?.classList.remove('open'));
    });
};

const initAdminLink = () => {
    document.querySelectorAll('a.admin-link[data-admin]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const url = new URL(location.href);
            url.searchParams.set('edit', 'true');
            location.href = url.toString();
        });
    });
};

initThemeSwitcher();
initSlideshows();
initNav();
initAccordions();
initAdminLink();
initLightbox();
initVideoPlayers();
observeVideoPlayers();
