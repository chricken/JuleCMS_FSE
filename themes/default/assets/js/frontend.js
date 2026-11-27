'use strict';

// Frontend-Skript für statische Seiten (aus dem SSG-Cache oder Fallback).
// Slideshow-Logik, Akkordeon-Toggle, Lightbox – alles lightweight ohne Editor.

import {initLightbox} from '/assets/js/lightbox.js';

const initSlideshows = () => {
    document.querySelectorAll('.block-slideshow').forEach(slideshow => {
        const slides = slideshow.querySelectorAll('.slide');
        if (slides.length < 2) return;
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

// Hamburger-Menü: Toggle + schließen beim Link-Klick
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
    // Admin-Link im Footer hängt ?edit=true an die aktuelle URL an
    document.querySelectorAll('a.admin-link[data-admin]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const url = new URL(location.href);
            url.searchParams.set('edit', 'true');
            location.href = url.toString();
        });
    });
};

initSlideshows();
initNav();
initAccordions();
initAdminLink();
initLightbox();
