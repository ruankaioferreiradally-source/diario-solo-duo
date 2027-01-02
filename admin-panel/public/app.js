
"use strict";

document.addEventListener("DOMContentLoaded", async () => {
  const loginForm = document.getElementById("login-form");
  const loginMessage = document.getElementById("login-message");
  const loginScreen = document.getElementById("login-screen");
  const appShell = document.getElementById("app-shell");
  const menuButton = document.getElementById("menu-button");
  const sidebar = document.getElementById("sidebar");
  const navigationLinks = document.querySelectorAll(".nav-link");

  function showPanel(admin) {
    loginScreen.hidden = true;
    appShell.hidden = false;

    const userChip = document.querySelector(".user-chip");

    if (userChip) {
      userChip.textContent =
        `${admin.username} (${admin.role === "owner" ? "Dono" : "Administrador"})`;
    }
  }

  async function checkSession() {
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "same-origin"
      });

      if (!response.ok) return;

      const data = await response.json();
      showPanel(data.admin);
    } catch (error) {
      console.error("Erro ao verificar sessão:", error);
    }
  }

  if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const username = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;

      loginMessage.textContent = "Verificando acesso...";

      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ username, password })
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Falha no login.");
        }

        loginForm.reset();
        loginMessage.textContent = "";
        showPanel(data.admin);
      } catch (error) {
        loginMessage.textContent = error.message;
      }
    });
  }

  if (menuButton && sidebar) {
    menuButton.addEventListener("click", () => {
      sidebar.classList.toggle("open");
    });
  }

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

  await checkSession();
});
