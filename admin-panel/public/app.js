
"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const loginForm = document.getElementById("login-form");
  const loginMessage = document.getElementById("login-message");
  const menuButton = document.getElementById("menu-button");
  const sidebar = document.getElementById("sidebar");
  const navigationLinks = document.querySelectorAll(".nav-link");

  // O login será conectado à autenticação segura do servidor.
  if (loginForm) {
    loginForm.addEventListener("submit", (event) => {
      event.preventDefault();

      if (loginMessage) {
        loginMessage.textContent =
          "A autenticação ainda será configurada no servidor.";
      }
    });
  }

  // Abrir e fechar o menu lateral no celular.
  if (menuButton && sidebar) {
    menuButton.addEventListener("click", () => {
      sidebar.classList.toggle("open");
    });
  }

  // Destacar a seção selecionada no menu.
  navigationLinks.forEach((link) => {
    link.addEventListener("click", () => {
      navigationLinks.forEach((item) => {
        item.classList.remove("active");
      });

      link.classList.add("active");

      if (sidebar) {
        sidebar.classList.remove("open");
      }
    });
  });
});
