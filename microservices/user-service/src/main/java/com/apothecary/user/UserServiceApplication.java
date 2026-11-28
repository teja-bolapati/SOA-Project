package com.apothecary.user;

import jakarta.persistence.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

@SpringBootApplication
public class UserServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(UserServiceApplication.class, args);
  }

  @Bean
  PasswordEncoder passwordEncoder() {
    return new BCryptPasswordEncoder();
  }

  @Bean
  SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    return http.csrf(c -> c.disable())
        .authorizeHttpRequests(a -> a.anyRequest().permitAll())
        .build();
  }
}

enum UserRole { ADMIN, CUSTOMER, PHARMACIST, WAREHOUSE_MANAGER }

@Entity
@Table(name = "users")
class UserEntity {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;
  public String name;
  @Column(unique = true, nullable = false)
  public String email;
  public String passwordHash;
  @Enumerated(EnumType.STRING)
  public UserRole role = UserRole.CUSTOMER;
  public String phone;
  public boolean active = true;
}

interface UserRepository extends JpaRepository<UserEntity, Long> {
  Optional<UserEntity> findByEmail(String email);
}

record RegisterRequest(String name, String email, String password, String phone) {}
record LoginRequest(String email, String password) {}
record UserDto(Long id, String name, String email, UserRole role, String phone, boolean active) {}

@RestController
@RequestMapping("/api/users")
class UserController {
  private final UserRepository repo;
  private final PasswordEncoder encoder;

  UserController(UserRepository repo, PasswordEncoder encoder) {
    this.repo = repo;
    this.encoder = encoder;
  }

  @PostMapping("/register")
  public UserDto register(@RequestBody RegisterRequest req) {
    if (repo.findByEmail(req.email().toLowerCase()).isPresent()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already exists");
    }
    UserEntity u = new UserEntity();
    u.name = req.name();
    u.email = req.email().toLowerCase();
    u.passwordHash = encoder.encode(req.password());
    u.phone = req.phone();
    u.role = UserRole.CUSTOMER;
    UserEntity saved = repo.save(u);
    return new UserDto(saved.id, saved.name, saved.email, saved.role, saved.phone, saved.active);
  }

  @PostMapping("/login")
  public Map<String, Object> login(@RequestBody LoginRequest req) {
    UserEntity u = repo.findByEmail(req.email().toLowerCase())
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials"));
    if (!encoder.matches(req.password(), u.passwordHash)) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
    }
    return Map.of("user", new UserDto(u.id, u.name, u.email, u.role, u.phone, u.active));
  }

  @GetMapping
  public List<UserDto> listAll() {
    return repo.findAll().stream()
        .map(u -> new UserDto(u.id, u.name, u.email, u.role, u.phone, u.active))
        .toList();
  }

  @GetMapping("/{id}")
  public UserDto getById(@PathVariable Long id) {
    UserEntity u = repo.findById(id)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    return new UserDto(u.id, u.name, u.email, u.role, u.phone, u.active);
  }
}
