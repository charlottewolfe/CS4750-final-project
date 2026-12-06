

let loggedInUser = null;
let currentOffset = 0;
const pageSize = 25;


// -------------------- GENERAL HELPERS --------------------

function showMessage(text, isError = false) {
  const message = document.getElementById("message");
  message.textContent = text;
  message.style.color = isError ? "#b00020" : "#16703a";
}

function createText(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}

async function getData(url) {
  return apiRequest(url);
}

async function sendData(url, method, body = null) {
  const options = {
    method,
    headers: { "Content-Type": "application/json" }
  };

  if (body !== null) {
    options.body = JSON.stringify(body);
  }

  return apiRequest(url, options);
}


// -------------------- NAVIGATION --------------------

function showPage(pageId) {
  document.querySelectorAll(".page").forEach(page => {
    page.hidden = true;
  });

  const page = document.getElementById(pageId);
  if (page) page.hidden = false;

  document.getElementById("message").textContent = "";

  if (pageId === "reviews") {
    loadMyReviews();
  }

  if (pageId === "lists") {
  loadMyLists();
}

}


// -------------------- BROWSE MUSIC --------------------

async function loadMusic() {
  const results = document.getElementById("musicResults");
  const details = document.getElementById("musicDetails");

  results.textContent = "Loading music...";
  details.replaceChildren();

  const search = document.getElementById("searchInput").value.trim();
  const kind = document.getElementById("kindFilter").value;
  const sort = document.getElementById("sortFilter").value;

  const params = new URLSearchParams({
    sort,
    order: "asc",
    limit: String(pageSize),
    offset: String(currentOffset)
  });

  if (search) params.set("q", search);
  if (kind) params.set("kind", kind);

  try {
    const data = await getData("/api/releases?" + params);

    results.replaceChildren();
    results.appendChild(
      createText("p", `${data.total} results found`)
    );

    if (data.rows.length === 0) {
      results.appendChild(createText("p", "No music found."));
      return;
    }

    data.rows.forEach(music => {
      const item = document.createElement("div");

      item.appendChild(createText("h3", music.name));

      item.appendChild(
        createText(
          "p",
          `${music.artists || "Unknown artist"} | ` +
          `${music.kind} | ${music.genre || "Unknown genre"} | ` +
          `Rating: ${music.avg_rating ?? "N/A"}`
        )
      );

      const button = document.createElement("button");
      button.textContent = "View Details";

      button.addEventListener("click", () => {
        loadMusicDetails(music.release_ID);
      });

      item.appendChild(button);
      results.appendChild(item);
    });

    // Pagination
    const previous = document.createElement("button");
    previous.textContent = "Previous";
    previous.disabled = currentOffset === 0;

    previous.addEventListener("click", () => {
      currentOffset = Math.max(0, currentOffset - pageSize);
      loadMusic();
    });

    const next = document.createElement("button");
    next.textContent = "Next";
    next.disabled = currentOffset + pageSize >= data.total;

    next.addEventListener("click", () => {
      currentOffset += pageSize;
      loadMusic();
    });

    results.append(previous, next);

  } catch (error) {
    results.textContent = "Could not load music.";
    showMessage(error.message, true);
    console.error(error);
  }
}


// -------------------- MUSIC DETAILS --------------------

async function loadMusicDetails(releaseId) {
  const container = document.getElementById("musicDetails");

  container.replaceChildren();
  container.textContent = "Loading details...";

  try {
    const music = await getData(`/api/releases/${releaseId}`);

    container.replaceChildren();

    container.appendChild(document.createElement("hr"));
    container.appendChild(createText("h2", music.name));

    const artistNames = (music.artists || [])
      .map(artist => artist.name)
      .join(", ");

    container.appendChild(
      createText("p", `Artist: ${artistNames || "Unknown"}`)
    );

    container.appendChild(
      createText("p", `Type: ${music.kind}`)
    );

    container.appendChild(
      createText("p", `Genre: ${music.genre || "Unknown"}`)
    );

    container.appendChild(
      createText(
        "p",
        `Average rating: ${music.avg_rating ?? "Not rated"}`
      )
    );

    if (music.release_date) {
      container.appendChild(
        createText(
          "p",
          `Release date: ${String(music.release_date).slice(0, 10)}`
        )
      );
    }

    // Show songs on an album
    if (music.tracks && music.tracks.length > 0) {
      container.appendChild(createText("h3", "Tracks"));

      const list = document.createElement("ul");

      music.tracks.forEach(track => {
        list.appendChild(createText("li", track.name));
      });

      container.appendChild(list);
    }

    // Display reviews and the review form
    await loadReleaseReviews(releaseId, container);
    await showAddToList(releaseId, container);

    container.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

  } catch (error) {
    container.textContent = "Could not load details.";
    showMessage(error.message, true);
    console.error(error);
  }
}


// -------------------- REVIEWS FOR A RELEASE --------------------

async function loadReleaseReviews(releaseId, container) {
  const section = document.createElement("div");

  section.appendChild(document.createElement("hr"));
  section.appendChild(createText("h3", "Reviews"));

  container.appendChild(section);

  // Only logged-in users can create reviews
  if (loggedInUser) {
    section.appendChild(createText("h4", "Write a Review"));

    const form = document.createElement("form");

    const ratingLabel = createText("label", "Rating: ");

    const rating = document.createElement("select");
    rating.required = true;

    for (let i = 1; i <= 5; i++) {
      const option = document.createElement("option");
      option.value = String(i);
      option.textContent = `${i} / 5`;
      rating.appendChild(option);
    }

    rating.value = "5";

    const comment = document.createElement("textarea");
    comment.placeholder = "Write your review...";
    comment.rows = 3;
    comment.maxLength = 5000;
    comment.style.display = "block";
    comment.style.width = "90%";

    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "Post Review";

    form.append(ratingLabel, rating, comment, submit);
    section.appendChild(form);

    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;

      try {
        await sendData(
          `/api/releases/${releaseId}/reviews`,
          "POST",
          {
            rating: Number(rating.value),
            comment: comment.value
          }
        );

        await loadMusicDetails(releaseId);
        showMessage("Review added successfully.");

      } catch (error) {
        showMessage(error.message, true);
      } finally {
        submit.disabled = false;
      }
    });

  } else {
    section.appendChild(
      createText("p", "Log in to write a review.")
    );
  }

  // Retrieve existing reviews
  try {
    const reviews = await getData(
      `/api/releases/${releaseId}/reviews`
    );

    if (reviews.length === 0) {
      section.appendChild(
        createText("p", "No reviews yet.")
      );
      return;
    }

    section.appendChild(createText("h4", "Other Reviews"));

    reviews.forEach(review => {
      const item = document.createElement("div");
      item.className = "review-item";

      item.appendChild(
        createText(
          "strong",
          `${review.username} - ${review.rating}/5`
        )
      );

      item.appendChild(
        createText("p", review.comment || "No comment.")
      );

      section.appendChild(item);
    });

  } catch (error) {
    section.appendChild(
      createText("p", "Could not load reviews.")
    );
    console.error(error);
  }
}


// -------------------- MY REVIEWS --------------------

async function loadMyReviews() {
  const container = document.getElementById("myReviews");
  container.replaceChildren();

  if (!loggedInUser) {
    container.textContent = "Please log in to view your reviews.";
    return;
  }

  container.textContent = "Loading your reviews...";

  try {
    const reviews = await getData("/api/reviews/mine");

    container.replaceChildren();

    if (reviews.length === 0) {
      container.textContent = "You haven't written any reviews yet.";
      return;
    }

    reviews.forEach(review => {
      const item = document.createElement("div");
      item.className = "review-item";

      item.appendChild(
        createText("h3", review.release_name)
      );

      const form = document.createElement("form");

      const ratingLabel = createText("label", "Rating: ");

      const rating = document.createElement("select");

      for (let i = 1; i <= 5; i++) {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = `${i} / 5`;
        rating.appendChild(option);
      }

      rating.value = String(review.rating);

      const comment = document.createElement("textarea");
      comment.value = review.comment || "";
      comment.rows = 3;
      comment.maxLength = 5000;
      comment.style.display = "block";
      comment.style.width = "90%";

      const save = document.createElement("button");
      save.type = "submit";
      save.textContent = "Save Changes";

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Delete Review";

      form.append(ratingLabel, rating, comment, save, remove);
      item.appendChild(form);
      container.appendChild(item);

      // UPDATE review
      form.addEventListener("submit", async event => {
        event.preventDefault();
        save.disabled = true;

        try {
          await sendData(
            `/api/reviews/${review.review_ID}`,
            "PUT",
            {
              rating: Number(rating.value),
              comment: comment.value
            }
          );

          await loadMyReviews();
          showMessage("Review updated successfully.");

        } catch (error) {
          showMessage(error.message, true);
          save.disabled = false;
        }
      });

      // DELETE review
      remove.addEventListener("click", async () => {
        const confirmed = confirm(
          "Are you sure you want to delete this review?"
        );

        if (!confirmed) return;

        remove.disabled = true;

        try {
          await sendData(
            `/api/reviews/${review.review_ID}`,
            "DELETE"
          );

          await loadMyReviews();
          showMessage("Review deleted successfully.");

        } catch (error) {
          showMessage(error.message, true);
          remove.disabled = false;
        }
      });
    });

  } catch (error) {
    container.textContent = "Could not load reviews.";
    showMessage(error.message, true);
  }
}


// -------------------- ACCOUNT / LOGIN --------------------

function updateAccountPage() {
  document.getElementById("loggedOut").hidden = !!loggedInUser;
  document.getElementById("loggedIn").hidden = !loggedInUser;

  if (!loggedInUser) return;

  document.getElementById("currentUser").textContent =
    loggedInUser.username;

  const form = document.getElementById("profileForm");

  form.elements.first_name.value =
    loggedInUser.first_name || "";

  form.elements.last_name.value =
    loggedInUser.last_name || "";

  form.elements.email.value =
    loggedInUser.email || "";

  form.elements.phone_number.value =
    loggedInUser.phone_number || "";
}

async function checkSession() {
  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin"
    });

    if (response.status === 401) {
      loggedInUser = null;
    } else if (response.ok) {
      loggedInUser = await response.json();
    } else {
      throw new Error("Could not check login status.");
    }

  } catch (error) {
    console.error(error);
    showMessage("Could not check login status.", true);
  }

  updateAccountPage();
}

async function loginOrRegister(form, endpoint, successMessage) {
  try {
    await sendData(
      endpoint,
      "POST",
      formValues(form)
    );

    await checkSession();
    form.reset();
    showMessage(successMessage);

  } catch (error) {
    showMessage(error.message, true);
  }
}


// -------------------- PAGE SETUP --------------------

document.addEventListener("DOMContentLoaded", () => {
  // Initial page
  showPage("browse");

  // Search music
  document.getElementById("searchForm")
    .addEventListener("submit", event => {
      event.preventDefault();
      currentOffset = 0;
      loadMusic();
    });

  // Login
  document.getElementById("loginForm")
    .addEventListener("submit", async event => {
      event.preventDefault();

      await loginOrRegister(
        event.currentTarget,
        "/api/auth/login",
        "Logged in successfully."
      );
    });

  // Register
  document.getElementById("registerForm")
    .addEventListener("submit", async event => {
      event.preventDefault();

      await loginOrRegister(
        event.currentTarget,
        "/api/auth/register",
        "Account created successfully."
      );
    });

  // Logout
  document.getElementById("logoutButton")
    .addEventListener("click", async () => {
      try {
        await sendData("/api/auth/logout", "POST");

        loggedInUser = null;
        updateAccountPage();

        showMessage("Logged out.");

      } catch (error) {
        showMessage(error.message, true);
      }
    });

  // Update profile
  document.getElementById("profileForm")
    .addEventListener("submit", async event => {
      event.preventDefault();

      try {
        await sendData(
          "/api/auth/me",
          "PUT",
          formValues(event.currentTarget)
        );

        await checkSession();
        showMessage("Profile updated successfully.");

      } catch (error) {
        showMessage(error.message, true);
      }
    });

  // Export reviews as CSV
  document.getElementById("exportButton")
    .addEventListener("click", () => {
      if (!loggedInUser) {
        showMessage("Please log in first.", true);
        return;
      }

      window.location.href =
        "/api/export/my-reviews?format=csv";
    });

  // Load database records and check login session
  loadMusic();
  checkSession();
});


/* -------------------- MY LISTS -------------------- */

let selectedListName = null;

// Load all lists belonging to the current user
async function loadMyLists() {
  const container = document.getElementById("myLists");
  const details = document.getElementById("listDetails");

  container.replaceChildren();
  details.replaceChildren();

  if (!loggedInUser) {
    container.textContent = "Please log in to view your lists.";
    return;
  }

  container.textContent = "Loading lists...";

  try {
    const lists = await getData("/api/lists");
    container.replaceChildren();

    if (lists.length === 0) {
      container.textContent = "You don't have any lists yet.";
      return;
    }

    lists.forEach(list => {
      const item = document.createElement("div");
      item.className = "list-item";

      item.appendChild(createText("h3", list.list_name));

      item.appendChild(createText(
        "p",
        `${list.item_count} item(s)`
      ));

      const viewButton = document.createElement("button");
      viewButton.textContent = "View List";

      viewButton.addEventListener("click", () => {
        loadListDetails(list.list_name);
      });

      const deleteButton = document.createElement("button");
      deleteButton.textContent = "Delete List";

      deleteButton.addEventListener("click", async () => {
        if (!confirm(`Delete "${list.list_name}"?`)) return;

        deleteButton.disabled = true;

        try {
          await sendData(
            `/api/lists/${encodeURIComponent(list.list_name)}`,
            "DELETE"
          );

          selectedListName = null;
          await loadMyLists();
          showMessage("List deleted successfully.");
        } catch (error) {
          showMessage(error.message, true);
          deleteButton.disabled = false;
        }
      });

      item.append(viewButton, deleteButton);
      container.appendChild(item);
    });

    // Reopen the selected list after refreshing
    if (selectedListName) {
      const exists = lists.some(
        list => list.list_name === selectedListName
      );

      if (exists) {
        await loadListDetails(selectedListName);
      } else {
        selectedListName = null;
      }
    }

  } catch (error) {
    container.textContent = "Could not load lists.";
    showMessage(error.message, true);
  }
}


// Display songs and albums inside one list
async function loadListDetails(listName) {
  const container = document.getElementById("listDetails");

  selectedListName = listName;
  container.replaceChildren();
  container.textContent = "Loading list...";

  try {
    const data = await getData(
      `/api/lists/${encodeURIComponent(listName)}`
    );

    container.replaceChildren();
    container.appendChild(document.createElement("hr"));
    container.appendChild(createText("h3", data.list_name));

    if (data.items.length === 0) {
      container.appendChild(
        createText("p", "This list is empty.")
      );
      return;
    }

    data.items.forEach(music => {
      const item = document.createElement("div");
      item.className = "list-item";

      item.appendChild(createText(
        "strong",
        `${music.name} (${music.kind})`
      ));

      const removeButton = document.createElement("button");
      removeButton.textContent = "Remove";

      removeButton.addEventListener("click", async () => {
        removeButton.disabled = true;

        try {
          await sendData(
            `/api/lists/${encodeURIComponent(listName)}/items/${music.release_ID}`,
            "DELETE"
          );

          await loadMyLists();
          showMessage("Item removed from list.");
        } catch (error) {
          showMessage(error.message, true);
          removeButton.disabled = false;
        }
      });

      item.appendChild(removeButton);
      container.appendChild(item);
    });

  } catch (error) {
    container.textContent = "Could not load list details.";
    showMessage(error.message, true);
  }
}


// Show a dropdown to add music to an existing list
async function showAddToList(releaseId, container) {
  const section = document.createElement("div");

  section.appendChild(document.createElement("hr"));
  section.appendChild(createText("h3", "Add to My List"));

  container.appendChild(section);

  if (!loggedInUser) {
    section.appendChild(
      createText("p", "Log in to add music to a list.")
    );
    return;
  }

  try {
    const lists = await getData("/api/lists");

    if (lists.length === 0) {
      section.appendChild(
        createText(
          "p",
          "Create a list under My Lists first."
        )
      );
      return;
    }

    const form = document.createElement("form");
    const select = document.createElement("select");

    lists.forEach(list => {
      const option = document.createElement("option");
      option.value = list.list_name;
      option.textContent = list.list_name;
      select.appendChild(option);
    });

    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "Add to List";

    form.append(select, button);
    section.appendChild(form);

    form.addEventListener("submit", async event => {
      event.preventDefault();

      button.disabled = true;

      try {
        await sendData(
          `/api/lists/${encodeURIComponent(select.value)}/items`,
          "POST",
          { release_id: releaseId }
        );

        showMessage("Music added to your list.");

      } catch (error) {
        showMessage(error.message, true);
      } finally {
        button.disabled = false;
      }
    });

  } catch (error) {
    section.appendChild(
      createText("p", "Could not load your lists.")
    );
    console.error(error);
  }
}


// Handle the existing Create List form
document.getElementById("createListForm")
  .addEventListener("submit", async event => {
    event.preventDefault();

    if (!loggedInUser) {
      showMessage("Please log in first.", true);
      return;
    }

    const input = document.getElementById("listName");
    const name = input.value.trim();

    if (!name) {
      showMessage("Enter a list name.", true);
      return;
    }

    const button = event.currentTarget.querySelector(
      'button[type="submit"]'
    );

    button.disabled = true;

    try {
      await sendData("/api/lists", "POST", {
        list_name: name
      });

      input.value = "";
      await loadMyLists();
      showMessage("List created successfully.");

    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
    }
  });


/* ---------- DARK / LIGHT MODE ---------- */

function setTheme(theme) {
  const dark = theme === "dark";

  document.body.classList.toggle("dark", dark);

  document.getElementById("themeToggle").textContent =
    dark ? "Light Mode" : "Dark Mode";

  localStorage.setItem("musicTheme", theme);
}

document.addEventListener("DOMContentLoaded", () => {
  // Restore the user's previous theme
  const savedTheme = localStorage.getItem("musicTheme");
  setTheme(savedTheme === "dark" ? "dark" : "light");

  // Switch themes
  document.getElementById("themeToggle")
    .addEventListener("click", () => {
      const isDark = document.body.classList.contains("dark");
      setTheme(isDark ? "light" : "dark");
    });

  // Highlight the selected navigation button
  const navButtons = document.querySelectorAll("nav button[data-page]");

  function selectNav(pageId) {
    navButtons.forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === pageId
      );
    });
  }

  navButtons.forEach(button => {
    button.addEventListener("click", () => {
      selectNav(button.dataset.page);
    });
  });

  selectNav("browse");
});
