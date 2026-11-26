var shareImageButton = document.querySelector("#share-image-button");
var createPostArea = document.querySelector("#create-post");
var closeCreatePostModalButton = document.querySelector(
  "#close-create-post-modal-btn",
);
var form = document.querySelector("form");
var titleInput = document.querySelector("#title");
var locationInput = document.querySelector("#location");
var sharedMomentsArea = document.querySelector("#shared-moments");

var DEFAULT_IMAGE = APP_CONFIG.defaultImage;
var url = APP_CONFIG.postsUrl;
var networkDataReceived = false;

function openCreatePostModal() {
  if (!createPostArea) return;

  createPostArea.style.display = "block";
  // forzamos un reflow para que la transición de entrada sí se vea
  void createPostArea.offsetHeight;
  createPostArea.style.transform = "translateY(0)";

  // deferredPrompt debe guardarlo app.js (evento beforeinstallprompt) en window
  if (window.deferredPrompt) {
    window.deferredPrompt.prompt();

    window.deferredPrompt.userChoice.then(function (choiceResult) {
      console.log(choiceResult.outcome);
      if (choiceResult.outcome === "dismissed") {
        console.log("User cancelled installation");
      } else {
        console.log("User added to home screen");
      }
    });

    window.deferredPrompt = null;
  }
}

function closeCreatePostModal() {
  window.camera.stop();
  if (createPostArea) {
    createPostArea.style.transform = "translateY(100vh)";
  }
}

if (shareImageButton) {
  shareImageButton.addEventListener("click", openCreatePostModal);
}

if (closeCreatePostModalButton) {
  closeCreatePostModalButton.addEventListener("click", closeCreatePostModal);
}

function clearCards() {
  if (sharedMomentsArea) {
    while (sharedMomentsArea.hasChildNodes()) {
      sharedMomentsArea.removeChild(sharedMomentsArea.lastChild);
    }
  }
}

function createCard(data) {
  if (!sharedMomentsArea || !data || typeof data !== "object") {
    return;
  }

  // acepta "image" o "imagen" (tu primer post en Firebase usa "imagen")
  var imgUrl = data.image || data.imagen || DEFAULT_IMAGE;

  var cardWrapper = document.createElement("div");
  cardWrapper.className = "shared-moment-card mdl-card mdl-shadow--2dp";

  var cardTitle = document.createElement("div");
  cardTitle.className = "mdl-card__title";
  cardTitle.style.backgroundImage = 'url("' + imgUrl + '")';
  cardTitle.style.backgroundSize = "cover";
  cardTitle.style.backgroundPosition = "center";
  cardTitle.style.height = "180px";
  cardWrapper.appendChild(cardTitle);

  var cardTitleTextElement = document.createElement("h2");
  cardTitleTextElement.style.color = "cyan";
  cardTitleTextElement.className = "mdl-card__title-text";
  cardTitleTextElement.textContent = data.title || "";
  cardTitle.appendChild(cardTitleTextElement);

  var cardSupportingText = document.createElement("div");
  cardSupportingText.className = "mdl-card__supporting-text";
  cardSupportingText.textContent = data.location || "";
  cardSupportingText.style.textAlign = "center";
  cardWrapper.appendChild(cardSupportingText);

  if (window.componentHandler) {
    componentHandler.upgradeElement(cardWrapper);
  }

  sharedMomentsArea.appendChild(cardWrapper);
}

function updateUI(dataArray) {
  clearCards();
  if (!Array.isArray(dataArray)) return;
  for (var i = 0; i < dataArray.length; i++) {
    createCard(dataArray[i]);
  }
  document.querySelector("#count-posts").textContent = dataArray.length;
  document.querySelector("#feed-empty").hidden = dataArray.length > 0;
}

// solo se convierten a post los valores que sean objetos
// (si Firebase responde un error o null, no se dibujan tarjetas basura)
function objectToArray(data) {
  var dataArray = [];
  if (!data || typeof data !== "object") return dataArray;
  for (var key in data) {
    if (data[key] && typeof data[key] === "object") {
      dataArray.push(data[key]);
    }
  }
  return dataArray;
}

function showLastSync() {
  var value = null;
  try { value = localStorage.getItem("lastSync"); } catch (e) {}
  document.querySelector("#last-sync").textContent = value
    ? "Última actualización: " + new Date(value).toLocaleString("es-MX")
    : "";
}

// 1) Red
function loadFromNetwork() {
  return fetch(url)
    .then(function (res) {
      if (!res.ok) {
        throw new Error("Firebase respondió " + res.status);
      }
      return res.json();
    })
    .then(function (data) {
      networkDataReceived = true;
      updateUI(objectToArray(data));
      try { localStorage.setItem("lastSync", new Date().toISOString()); } catch (e) {}
      showLastSync();
    });
}

function refreshFeed() {
  return loadFromNetwork().catch(function (err) {
    console.log("Sin red o error de Firebase, se usan datos locales", err);
  });
}

// Cola local de publicaciones sin enviar.
function renderPending() {
  return readAllData("sync-posts").then(function (posts) {
    var list = document.querySelector("#pending-list");
    list.textContent = "";
    posts.forEach(function (post) {
      var item = document.createElement("li");
      item.className = "mdl-list__item";
      item.textContent = post.title + " · " + post.location;
      list.appendChild(item);
    });
    document.querySelector("#pending-empty").hidden = posts.length > 0;
    document.querySelector("#count-pending").textContent = posts.length;
  });
}

// Envía la cola desde la página; evita dos envíos simultáneos.
var flushing = false;
function flushPending() {
  if (flushing || !navigator.onLine) return Promise.resolve();
  flushing = true;
  return sendPendingPosts()
    .catch(function (err) {
      console.log("Quedan publicaciones pendientes", err);
    })
    .then(function () {
      flushing = false;
      return renderPending();
    })
    .then(refreshFeed);
}

var hasSync = "serviceWorker" in navigator && "SyncManager" in window;

function showToast(message) {
  var toast = document.querySelector("#confirmation-toast");
  if (toast.MaterialSnackbar) {
    toast.MaterialSnackbar.showSnackbar({ message: message });
  }
}

// 2) Caché (IndexedDB)
readAllData("posts").then(function (data) {
  if (!networkDataReceived) {
    updateUI(data);
  }
});
showLastSync();
renderPending();
refreshFeed();

if (hasSync) {
  // El service worker avisa cuando terminó de enviar la cola.
  navigator.serviceWorker.addEventListener("message", function (event) {
    if (event.data && event.data.type === "posts-synced") {
      renderPending().then(refreshFeed);
    }
  });
  window.addEventListener("online", refreshFeed);
} else {
  // Navegadores sin Background Sync: la página envía la cola al volver la red.
  window.addEventListener("online", flushPending);
  flushPending();
}

function resetForm() {
  form.reset();
  window.camera.reset();
  // MDL deja la clase is-dirty en los campos; hay que limpiarla
  var fields = form.querySelectorAll(".mdl-textfield");
  for (var i = 0; i < fields.length; i++) {
    fields[i].classList.remove("is-dirty", "is-focused", "is-invalid");
  }
}

if (form) {
  form.addEventListener("submit", function (event) {
    event.preventDefault();

    if (titleInput.value.trim() === "" || locationInput.value.trim() === "") {
      alert("Escribe un título y una ubicación.");
      return;
    }

    // copiamos los valores ANTES de limpiar el formulario
    var post = {
      id: new Date().toISOString(),
      title: titleInput.value.trim(),
      location: locationInput.value.trim(),
      image: window.camera.photo || DEFAULT_IMAGE,
    };

    closeCreatePostModal();

    // Siempre se guarda primero en local: así no se pierde si falla la red.
    writeData("sync-posts", post)
      .then(function () {
        resetForm();
        showToast("Publicación guardada, se enviará en cuanto haya red.");
        return renderPending();
      })
      .then(function () {
        if (hasSync) {
          return navigator.serviceWorker.ready.then(function (sw) {
            return sw.sync.register("sync-new-posts");
          });
        }
        return flushPending();
      })
      .catch(function (err) {
        console.log(err);
      });
  });
}
