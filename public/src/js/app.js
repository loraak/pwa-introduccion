// comprueba si el navegador soporta Service Workers. 
if ('serviceWorker' in navigator) { 
    // Registra el archivo /sw.js. 
    navigator.serviceWorker.register('/sw.js')
        // funciona el registro e imprime esto. 
        .then(function() {
            console.log('Service Worker Registered!');
        }
    )
}

window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.deferredPrompt = e;
});

// Router del lado del cliente: cada vista es una <section data-view> y se elige con el hash.
function showView() {
    var views = document.querySelectorAll('.view');
    if (!views.length) return;
    var name = location.hash.replace('#/', '') || 'inicio';
    if (!document.querySelector('.view[data-view="' + name + '"]')) name = 'inicio';
    views.forEach(function (view) {
        view.hidden = view.getAttribute('data-view') !== name;
    });
    var drawer = document.querySelector('.mdl-layout__drawer.is-visible');
    var layout = document.querySelector('.mdl-layout');
    if (drawer && layout && layout.MaterialLayout) layout.MaterialLayout.toggleDrawer();
}
window.addEventListener('hashchange', showView);
showView();

function showConnectionStatus() {
    var banner = document.querySelector('#connection-banner');
    if (banner) banner.hidden = navigator.onLine;
}
window.addEventListener('online', showConnectionStatus);
window.addEventListener('offline', showConnectionStatus);
showConnectionStatus();

// Notificación local de confirmación (no es Web Push: no hay servidor que envíe mensajes).
document.querySelectorAll('.enable-notifications').forEach(function (button) {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        button.hidden = true;
        return;
    }
    button.addEventListener('click', function () {
        Notification.requestPermission().then(function (permission) {
            if (permission !== 'granted') return;
            navigator.serviceWorker.ready.then(function (registration) {
                registration.showNotification('UTEQGram', {
                    body: 'Notificaciones habilitadas',
                    icon: '/src/images/icons/icon-192.png'
                });
            });
        });
    });
});